// Koyu ahşap kitaplık sahnesi. Raflar arası sıralama ve taşıma dnd-kit ile yapılır.
import { useMemo, useRef, useState, type CSSProperties, type FormEvent, type HTMLAttributes } from 'react';
import {
  closestCorners,
  DndContext,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  TouchSensor,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { horizontalListSortingStrategy, SortableContext, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import type { Bookcase, BookItem, DecorItem, ShelfItem } from '../types/library';
import { applyShelfLayoutMove } from '../db/database';
import { splitBookcaseName } from '../utils/bookUi';
import {
  compactSourceShelfAfterRemoval,
  computeShelfDropPlacement,
  getShelfItemWidth,
} from '../utils/shelfLayout';
import { BookSpine3D } from './BookSpine3D';
import { DecorItemView, FairyLights } from './DecorSvg';

/**
 * Fare ve kalem için PointerSensor. Dokunmatikte TouchSensor gecikmeli çalışsın diye
 * dokunma olaylarını bu sensör başlatmaz. Böylece Android'de dikey kaydırma kilitlenmez.
 */
class MousePointerSensor extends PointerSensor {
  static activators = [
    {
      eventName: 'onPointerDown' as const,
      handler: (
        event: Parameters<(typeof PointerSensor.activators)[number]['handler']>[0],
        options: Parameters<(typeof PointerSensor.activators)[number]['handler']>[1],
      ) => {
        if (event.nativeEvent.pointerType === 'touch') return false;
        return PointerSensor.activators[0]!.handler(event, options);
      },
    },
  ];
}

const TOUCH_SENSOR_OPTIONS = { activationConstraint: { delay: 250, tolerance: 6 } };
const POINTER_SENSOR_OPTIONS = { activationConstraint: { distance: 6 } };
const DRAG_SUPPRESS_MS = 320;

const shelfCollisionDetection: CollisionDetection = (args) => {
  const pointerCollisions = pointerWithin(args);
  if (pointerCollisions.length > 0) {
    const itemCollision = pointerCollisions.find(
      (collision) => !String(collision.id).startsWith('shelf-'),
    );
    return [itemCollision ?? pointerCollisions[0]!];
  }
  return closestCorners(args);
};

interface BookshelfViewProps {
  bookcase: Bookcase;
  bookcases: readonly Bookcase[];
  activeBookcaseIndex: number;
  /** Tüm kitaplıkların öğeleri. Bileşen yalnızca etkin kitaplığı süzer. */
  items: readonly ShelfItem[];
  evening: boolean;
  activeBookId: string | null;
  dimmedIds: ReadonlySet<string> | null;
  rainPlaying: boolean;
  onToggleRain: () => void;
  onToggleLit: (itemId: string, nextLit: boolean) => void;
  onSelectBook: (book: BookItem) => void;
  onSwitchBookcase: (index: number) => void;
  onAddBookcase: (name: string) => Promise<void> | void;
}

interface SortableBookProps {
  book: BookItem;
  isActive: boolean;
  isDimmed: boolean;
  isHighlighted: boolean;
  onSelect: (book: BookItem) => void;
}

function SortableBook({ book, isActive, isDimmed, isHighlighted, onSelect }: SortableBookProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: book.id,
    data: { shelfIndex: book.shelfIndex, kind: 'book' },
  });

  const style: CSSProperties = {
    transform: CSS.Translate.toString(transform),
    transition,
    opacity: isDragging ? 0.22 : 1,
    marginLeft: book.gapBefore ? `${book.gapBefore}px` : undefined,
  };

  return (
    <div ref={setNodeRef} style={style} className="relative shrink-0" data-item-id={book.id}>
      <BookSpine3D
        book={book}
        isActive={isActive}
        isDimmed={isDimmed}
        isHighlighted={isHighlighted}
        onSelect={onSelect}
        dragHandleProps={{
          ...(attributes as HTMLAttributes<HTMLDivElement>),
          ...(listeners as HTMLAttributes<HTMLDivElement>),
        }}
      />
    </div>
  );
}

interface SortableDecorProps {
  item: DecorItem;
  evening: boolean;
  rainPlaying: boolean;
  onToggleRain: () => void;
  onToggleLit: () => void;
}

function SortableDecor({ item, evening, rainPlaying, onToggleRain, onToggleLit }: SortableDecorProps) {
  const { listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id,
    data: { shelfIndex: item.shelfIndex, kind: 'decor' },
  });

  const style: CSSProperties = {
    transform: CSS.Translate.toString(transform),
    transition,
    opacity: isDragging ? 0.22 : 1,
    marginLeft: item.gapBefore ? `${item.gapBefore}px` : undefined,
  };

  const hangsFromTop = item.decorType === 'lantern-hanging';

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`relative shrink-0 ${hangsFromTop ? '-mt-7 self-start' : ''}`}
      {...(listeners as HTMLAttributes<HTMLDivElement>)}
      data-item-id={item.id}
      data-sortable-decor={item.id}
    >
      <DecorItemView
        type={item.decorType}
        evening={evening}
        lit={item.lit}
        rainPlaying={rainPlaying}
        onToggleRain={onToggleRain}
        onToggleLit={onToggleLit}
      />
    </div>
  );
}

interface ShelfRowProps {
  shelfIndex: number;
  items: readonly ShelfItem[];
  evening: boolean;
  activeBookId: string | null;
  dimmedIds: ReadonlySet<string> | null;
  rainPlaying: boolean;
  onSelectBook: (book: BookItem) => void;
  onToggleRain: () => void;
  onToggleLit: (item: DecorItem) => void;
  registerScrollRef: (node: HTMLDivElement | null) => void;
}

function ShelfRow({
  shelfIndex,
  items,
  evening,
  activeBookId,
  dimmedIds,
  rainPlaying,
  onSelectBook,
  onToggleRain,
  onToggleLit,
  registerScrollRef,
}: ShelfRowProps) {
  const { setNodeRef, isOver } = useDroppable({
    id: `shelf-${shelfIndex}`,
    data: { shelfIndex },
  });
  const ids = items.map((item) => item.id);
  const showFairyLights = shelfIndex % 2 === 0;

  return (
    <div className="relative" data-shelf-row={shelfIndex}>
      <div
        ref={setNodeRef}
        data-shelf-drop={shelfIndex}
        className={`shelf-interior relative h-[202px] overflow-hidden rounded-[4px] transition-shadow duration-200 ${
          isOver ? 'shadow-[inset_0_0_0_2px_rgba(255,180,94,0.72)]' : ''
        }`}
      >
        {showFairyLights ? <FairyLights evening={evening} /> : null}
        <div
          ref={registerScrollRef}
          data-shelf-scroll={shelfIndex}
          className="shelf-row-scroll shelf-side-shadow perspective-shelf relative z-[2] flex h-full items-end gap-[3px] overflow-x-auto overflow-y-hidden px-2.5 pb-0 pt-7"
        >
          <SortableContext items={ids} strategy={horizontalListSortingStrategy}>
            {items.map((item) =>
              item.kind === 'book' ? (
                <SortableBook
                  key={item.id}
                  book={item}
                  isActive={activeBookId === item.id}
                  isDimmed={Boolean(dimmedIds && !dimmedIds.has(item.id))}
                  isHighlighted={Boolean(dimmedIds && dimmedIds.has(item.id))}
                  onSelect={onSelectBook}
                />
              ) : (
                <SortableDecor
                  key={item.id}
                  item={item}
                  evening={evening}
                  rainPlaying={rainPlaying}
                  onToggleRain={onToggleRain}
                  onToggleLit={() => onToggleLit(item)}
                />
              ),
            )}
          </SortableContext>
          {items.length === 0 ? (
            <p className="pointer-events-none flex h-full w-full items-center justify-center pb-3 text-xs text-[#8e97a8]">
              Bu raf boş. Kitap veya süs ekle.
            </p>
          ) : null}
        </div>
      </div>
      <div className="shelf-board h-[16px] w-full" aria-hidden="true" />
    </div>
  );
}

export function BookshelfView({
  bookcase,
  bookcases,
  activeBookcaseIndex,
  items,
  evening,
  activeBookId,
  dimmedIds,
  rainPlaying,
  onToggleRain,
  onToggleLit,
  onSelectBook,
  onSwitchBookcase,
  onAddBookcase,
}: BookshelfViewProps) {
  const [activeDragId, setActiveDragId] = useState<string | null>(null);
  const [addingBookcase, setAddingBookcase] = useState(false);
  const [newBookcaseName, setNewBookcaseName] = useState('');
  const [addBusy, setAddBusy] = useState(false);
  const suppressClickUntil = useRef(0);
  const shelfScrollRefs = useRef<Array<HTMLDivElement | null>>([]);

  const sensors = useSensors(
    useSensor(TouchSensor, TOUCH_SENSOR_OPTIONS),
    useSensor(MousePointerSensor, POINTER_SENSOR_OPTIONS),
  );

  const itemsById = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);

  const shelfMap = useMemo(() => {
    const map = new Map<number, ShelfItem[]>();
    for (let index = 0; index < bookcase.shelfCount; index += 1) map.set(index, []);
    for (const item of items) {
      if (item.bookcaseId !== bookcase.id) continue;
      const list = map.get(item.shelfIndex);
      if (list) list.push(item);
    }
    for (const list of map.values()) {
      list.sort((left, right) => left.order - right.order || left.id.localeCompare(right.id));
    }
    return map;
  }, [items, bookcase.id, bookcase.shelfCount]);

  const activeDragItem = activeDragId ? itemsById.get(activeDragId) ?? null : null;
  const { subtitle } = splitBookcaseName(bookcase.name);
  const bookcaseCount = bookcases.length;

  const handleDragStart = (event: DragStartEvent) => {
    setActiveDragId(String(event.active.id));
    suppressClickUntil.current = 0;
  };

  const handleDragCancel = () => {
    setActiveDragId(null);
    suppressClickUntil.current = Date.now() + DRAG_SUPPRESS_MS;
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    setActiveDragId(null);
    suppressClickUntil.current = Date.now() + DRAG_SUPPRESS_MS;

    const activeId = String(active.id);
    const activeItem = itemsById.get(activeId);
    if (!activeItem) return;

    const translated = active.rect.current.translated ?? active.rect.current.initial;
    const translatedCenterY = translated.top + translated.height / 2;
    const overId = over ? String(over.id) : null;
    const scrollEls = shelfScrollRefs.current;

    let targetShelf: number | null = null;
    for (let shelfIndex = 0; shelfIndex < bookcase.shelfCount; shelfIndex += 1) {
      const scrollEl = scrollEls[shelfIndex];
      if (!scrollEl) continue;
      const row = scrollEl.closest<HTMLElement>('[data-shelf-row]') ?? scrollEl;
      const rowRect = row.getBoundingClientRect();
      if (translatedCenterY >= rowRect.top && translatedCenterY <= rowRect.bottom) {
        targetShelf = shelfIndex;
        break;
      }
    }

    if (targetShelf === null && overId) {
      if (overId.startsWith('shelf-')) {
        const parsed = Number(overId.slice('shelf-'.length));
        if (Number.isInteger(parsed)) targetShelf = parsed;
      } else {
        const overItem = itemsById.get(overId);
        if (overItem) targetShelf = overItem.shelfIndex;
      }
    }
    if (targetShelf === null || targetShelf < 0 || targetShelf >= bookcase.shelfCount) return;

    const targetEl = scrollEls[targetShelf];
    if (!targetEl) return;

    const computed = window.getComputedStyle(targetEl);
    const paddingLeft = Number.parseFloat(computed.paddingLeft) || 0;
    const paddingRight = Number.parseFloat(computed.paddingRight) || 0;
    const shelfInnerWidth = Math.max(0, targetEl.clientWidth - paddingLeft - paddingRight);
    const shelfRect = targetEl.getBoundingClientRect();
    const dropLeft = translated.left - shelfRect.left - paddingLeft + targetEl.scrollLeft;

    const activeWidth =
      translated.width > 0 ? translated.width : getShelfItemWidth(activeItem);
    const itemWidths: Record<string, number> = { [activeId]: activeWidth };
    const targetShelfItems = shelfMap.get(targetShelf) ?? [];

    for (const item of targetShelfItems) {
      if (item.id === activeId) continue;
      const escapedId =
        typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
          ? CSS.escape(item.id)
          : item.id;
      const element = targetEl.querySelector<HTMLElement>(`[data-item-id="${escapedId}"]`);
      if (!element) continue;
      const width = element.getBoundingClientRect().width;
      if (width > 0) itemWidths[item.id] = width;
    }

    const sameShelf = targetShelf === activeItem.shelfIndex;
    const sourceShelfItems = shelfMap.get(activeItem.shelfIndex) ?? [];
    const sourceLayout = sameShelf
      ? undefined
      : compactSourceShelfAfterRemoval(sourceShelfItems, activeId);
    const targetItems = sameShelf
      ? compactSourceShelfAfterRemoval(targetShelfItems, activeId)
      : targetShelfItems.filter((item) => item.id !== activeId);

    const targetLayout = computeShelfDropPlacement({
      targetItems,
      activeItem,
      dropLeft,
      shelfInnerWidth,
      itemWidths,
    });

    void applyShelfLayoutMove(
      activeId,
      bookcase.id,
      targetShelf,
      targetLayout,
      sourceLayout,
    ).catch(() => undefined);
  };

  const guardClick = () => Date.now() < suppressClickUntil.current;

  const handleSelectBook = (book: BookItem) => {
    if (guardClick()) return;
    onSelectBook(book);
  };

  const handleToggleRain = () => {
    if (guardClick()) return;
    onToggleRain();
  };

  const handleToggleLit = (item: DecorItem) => {
    if (guardClick()) return;
    const current = item.lit !== undefined ? item.lit : evening;
    onToggleLit(item.id, !current);
  };

  const switchBy = (delta: number) => {
    if (bookcaseCount < 2) return;
    const next = (activeBookcaseIndex + delta + bookcaseCount) % bookcaseCount;
    onSwitchBookcase(next);
  };

  const submitBookcase = async (event: FormEvent) => {
    event.preventDefault();
    const cleanName = newBookcaseName.trim();
    if (!cleanName || addBusy) return;
    setAddBusy(true);
    try {
      await onAddBookcase(cleanName);
      setNewBookcaseName('');
      setAddingBookcase(false);
    } finally {
      setAddBusy(false);
    }
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={shelfCollisionDetection}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      onDragCancel={handleDragCancel}
    >
      <section
        className="parchment-frame noise-overlay relative rounded-[26px] sm:rounded-[30px]"
        aria-label={`${bookcase.name} kitaplığı`}
      >
        <div className="relative z-[2] p-2 sm:p-3 md:p-4">
          {/* Koyu ahşap kitaplık gövdesi */}
          <div className="bookcase-carcass relative overflow-hidden rounded-t-[18px] rounded-b-[12px]">
            <div className="bookcase-crown h-[14px] w-full" aria-hidden="true" />
            <div className="relative px-[9px] sm:px-3.5">
              <div className="flex flex-col">
                {Array.from({ length: bookcase.shelfCount }, (_, shelfIndex) => (
                  <ShelfRow
                    key={shelfIndex}
                    shelfIndex={shelfIndex}
                    items={shelfMap.get(shelfIndex) ?? []}
                    evening={evening}
                    activeBookId={activeBookId}
                    dimmedIds={dimmedIds}
                    rainPlaying={rainPlaying}
                    onSelectBook={handleSelectBook}
                    onToggleRain={handleToggleRain}
                    onToggleLit={handleToggleLit}
                    registerScrollRef={(node) => {
                      shelfScrollRefs.current[shelfIndex] = node;
                    }}
                  />
                ))}
              </div>
            </div>
            <div
              className="h-[18px] w-full"
              style={{
                background: 'linear-gradient(180deg, #262e3b 0%, #1a212c 60%, #121821 100%)',
                boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.1)',
              }}
              aria-hidden="true"
            />
          </div>

          {/* Kitaplık sayfalayıcı */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-1 sm:mt-4">
            <div className="flex items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                aria-label="Önceki kitaplık"
                onClick={() => switchBy(-1)}
                disabled={bookcaseCount < 2}
                className="flex size-9 items-center justify-center rounded-full border border-frame-line bg-paper text-ink transition-colors hover:border-brass disabled:cursor-not-allowed disabled:opacity-35"
              >
                <ChevronLeft size={17} aria-hidden="true" />
              </button>
              <div className="min-w-[104px] max-w-[190px] px-1 text-center">
                <p className="font-display text-[15px] font-semibold leading-none text-ink sm:text-base">
                  {activeBookcaseIndex + 1}. kitaplık
                </p>
                {subtitle ? (
                  <p className="mt-1 truncate text-[11px] text-ink-muted sm:text-xs" title={subtitle}>
                    {subtitle}
                  </p>
                ) : null}
              </div>
              <button
                type="button"
                aria-label="Sonraki kitaplık"
                onClick={() => switchBy(1)}
                disabled={bookcaseCount < 2}
                className="flex size-9 items-center justify-center rounded-full border border-frame-line bg-paper text-ink transition-colors hover:border-brass disabled:cursor-not-allowed disabled:opacity-35"
              >
                <ChevronRight size={17} aria-hidden="true" />
              </button>
            </div>

            {addingBookcase ? (
              <form onSubmit={submitBookcase} className="flex items-center gap-1.5">
                <input
                  autoFocus
                  value={newBookcaseName}
                  onChange={(event) => setNewBookcaseName(event.target.value)}
                  placeholder="Kitaplık adı"
                  aria-label="Yeni kitaplık adı"
                  maxLength={40}
                  className="w-[132px] rounded-lg border border-frame-line bg-paper px-2.5 py-1.5 text-xs text-ink outline-none transition-colors placeholder:text-ink-muted/70 focus:border-brass sm:w-[160px]"
                />
                <button
                  type="submit"
                  disabled={!newBookcaseName.trim() || addBusy}
                  className="rounded-lg bg-shelf px-2.5 py-1.5 text-xs font-semibold text-paper-bright transition-colors hover:bg-shelf-bevel disabled:opacity-50"
                >
                  Ekle
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAddingBookcase(false);
                    setNewBookcaseName('');
                  }}
                  className="rounded-lg px-2 py-1.5 text-xs font-semibold text-ink-muted transition-colors hover:text-ink"
                >
                  Vazgeç
                </button>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => setAddingBookcase(true)}
                className="inline-flex items-center gap-1 rounded-full border border-frame-line bg-paper px-3 py-1.5 text-xs font-semibold text-ink transition-colors hover:border-brass"
              >
                <Plus size={14} aria-hidden="true" />
                Yeni kitaplık
              </button>
            )}
          </div>
        </div>
      </section>

      <DragOverlay dropAnimation={{ duration: 200, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)' }}>
        {activeDragItem ? (
          <div
            className="pointer-events-none relative"
            style={{ filter: 'drop-shadow(0 16px 14px rgba(0,0,0,0.48))' }}
          >
            {activeDragItem.kind === 'book' ? (
              <BookSpine3D book={activeDragItem} isDragOverlay />
            ) : (
              <DecorItemView
                type={activeDragItem.decorType}
                evening={evening}
                lit={activeDragItem.lit}
                rainPlaying={rainPlaying}
                interactive={false}
              />
            )}
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}
