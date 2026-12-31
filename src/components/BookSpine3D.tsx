// Raf üzerinde duran 3B kitap sırtı. Seçilince öne çekilir ve gerçek kapağı görünür.
import {
  useState,
  type HTMLAttributes,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { motion } from 'motion/react';
import type { BookItem } from '../types/library';
import { calculateSpineWidth } from '../utils/bookGeometry';
import { useCoverUrl } from '../hooks/useCoverUrl';

interface BookSpine3DProps {
  book: BookItem;
  isActive?: boolean;
  isDimmed?: boolean;
  isHighlighted?: boolean;
  isDragOverlay?: boolean;
  onSelect?: (book: BookItem) => void;
  /** Sürükleme tutamaç özellikleri. Kitaplık görünümü tarafından verilir. */
  dragHandleProps?: HTMLAttributes<HTMLDivElement>;
}

const SPRING = { type: 'spring' as const, stiffness: 340, damping: 26, mass: 0.75 };

export function BookSpine3D({
  book,
  isActive = false,
  isDimmed = false,
  isHighlighted = false,
  isDragOverlay = false,
  onSelect,
  dragHandleProps,
}: BookSpine3DProps) {
  const width = calculateSpineWidth(book.pages);
  const height = book.heightPx;
  const coverSrc = useCoverUrl(book.coverBlobId, book.coverUrl);
  const [hovered, setHovered] = useState(false);

  const showAuthor = width >= 42;
  const titleFontSize = width >= 46 ? 13 : width >= 38 ? 12 : 11;
  const canPeek = hovered && !isActive && !isDragOverlay;

  const animate = isDragOverlay
    ? { y: -4, scale: 1.05, rotateY: -14, z: 0, opacity: 1, filter: 'none' }
    : isActive
      ? { y: -14, scale: 1.07, rotateY: -24, z: 18, opacity: 1, filter: 'none' }
      : canPeek
        ? { y: -5, scale: 1.025, rotateY: -8, z: 4, opacity: isDimmed ? 0.3 : 1, filter: isDimmed ? 'saturate(0.3) brightness(0.76)' : 'none' }
        : {
            y: 0,
            scale: 1,
            rotateY: 0,
            z: 0,
            opacity: isDimmed ? 0.24 : 1,
            filter: isDimmed ? 'saturate(0.28) brightness(0.74)' : isHighlighted ? 'brightness(1.12) saturate(1.06)' : 'none',
          };

  const handleSelect = () => {
    if (isDragOverlay) return;
    onSelect?.(book);
  };

  const commonProps = isDragOverlay
    ? {}
    : {
        ...dragHandleProps,
        'data-book-id': book.id,
        role: 'button',
        tabIndex: 0,
        'aria-label': `${book.title}, ${book.author}`,
        'aria-pressed': isActive,
        onClick: handleSelect,
        onKeyDown: (event: ReactKeyboardEvent<HTMLDivElement>) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            handleSelect();
          }
        },
        onPointerEnter: (event: ReactPointerEvent<HTMLDivElement>) => {
          if (event.pointerType === 'mouse') setHovered(true);
        },
        onPointerLeave: () => setHovered(false),
      };

  return (
    <div
      {...commonProps}
      className={`drag-none relative block shrink-0 rounded-[3px] outline-none ${isActive ? 'z-20' : 'z-[1]'}`}
      style={{
        width,
        height,
        touchAction: isActive || isDragOverlay ? 'auto' : 'pan-y',
      }}
    >
      {/* Raf temas gölgesi */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-[5px] left-[8%] right-[8%] h-[7px] rounded-full"
        style={{
          background: 'radial-gradient(ellipse at center, rgba(0,0,0,0.6) 0%, transparent 72%)',
          opacity: isActive ? 0.35 : 0.6,
        }}
      />

      <motion.div
        className="relative h-full w-full"
        style={{
          transformPerspective: 1000,
          transformStyle: 'preserve-3d',
          transformOrigin: 'left center',
        }}
        animate={animate}
        transition={isDragOverlay ? { duration: 0.12 } : SPRING}
        initial={false}
      >
        {/* Sırt yüzeyi */}
        <div
          className="absolute inset-0 overflow-hidden rounded-[2px_2px_3px_3px]"
          style={{
            backgroundColor: book.spineColor,
            color: book.spineTextColor,
            boxShadow:
              'inset 0 0 0 1px rgba(0,0,0,0.22), 0 5px 8px -4px rgba(0,0,0,0.55)',
          }}
        >
          <span className="book-grain pointer-events-none absolute inset-0 opacity-70" aria-hidden="true" />
          <span className="spine-cover-shade pointer-events-none absolute inset-0" aria-hidden="true" />

          {/* Üst kâğıt kesiti ve yaldız bantlar */}
          <span className="paper-edge pointer-events-none absolute inset-x-[1px] top-0 h-[5px] rounded-t-[2px]" aria-hidden="true" />
          <span
            className="pointer-events-none absolute inset-x-0 top-[10px] h-[3px]"
            style={{
              backgroundColor: book.spineAccent,
              boxShadow: '0 1px 0 rgba(0,0,0,0.28), inset 0 1px 0 rgba(255,255,255,0.28)',
            }}
            aria-hidden="true"
          />
          <span
            className="pointer-events-none absolute inset-x-0 top-[15.5px] h-px opacity-70"
            style={{ backgroundColor: book.spineAccent }}
            aria-hidden="true"
          />
          <span
            className="pointer-events-none absolute inset-x-0 bottom-[12px] h-[3px]"
            style={{
              backgroundColor: book.spineAccent,
              boxShadow: '0 -1px 0 rgba(0,0,0,0.22), inset 0 1px 0 rgba(255,255,255,0.2)',
            }}
            aria-hidden="true"
          />
          <span
            className="pointer-events-none absolute inset-x-0 bottom-[17.5px] h-px opacity-70"
            style={{ backgroundColor: book.spineAccent }}
            aria-hidden="true"
          />

          {/* Dikey başlık */}
          <div
            className={`pointer-events-none absolute bottom-[24px] top-[24px] flex justify-center overflow-hidden ${showAuthor ? 'left-[17px] right-[5px]' : 'left-[2px] right-[2px]'}`}
          >
            <span
              className="book-spine-title font-display font-semibold"
              style={{
                fontSize: titleFontSize,
                letterSpacing: '0.015em',
                maxHeight: '100%',
                textShadow: '0 1px 1px rgba(0,0,0,0.22)',
              }}
            >
              {book.title}
            </span>
          </div>

          {/* Geniş sırtlarda yazar adı */}
          {showAuthor ? (
            <div className="pointer-events-none absolute bottom-[28px] left-[4px] top-[40px] flex justify-center overflow-hidden opacity-80">
              <span
                className="book-spine-author font-sans font-semibold"
                style={{ fontSize: 8, letterSpacing: '0.03em', maxHeight: '100%' }}
              >
                {book.author}
              </span>
            </div>
          ) : null}

          {/* Gerçek kapak varsa sağ kenarda ince kapak izi */}
          {coverSrc ? (
            <span
              data-cover-edge="true"
              className="pointer-events-none absolute bottom-[6px] right-0 top-[6px] w-[6px] rounded-r-[2px]"
              style={{
                backgroundImage: `url("${coverSrc}")`,
                backgroundSize: 'cover',
                backgroundPosition: 'left center',
                boxShadow: 'inset 1px 0 0 rgba(0,0,0,0.4), -1px 0 0 rgba(255,255,255,0.22)',
              }}
              aria-hidden="true"
            />
          ) : null}
        </div>

        {/* Açılan ön kapak paneli (3B düzlemde sağa bakar) */}
        <div className="book-cover-panel pointer-events-none" aria-hidden="true" style={{ backgroundColor: book.spineColor }}>
          <span className="paper-edge-vertical absolute inset-y-0 left-0 w-[6px]" />
          {coverSrc ? (
            <img
              src={coverSrc}
              alt=""
              draggable={false}
              className="absolute inset-y-0 left-[6px] h-full w-[calc(100%-6px)] object-cover"
            />
          ) : (
            <div
              className="absolute inset-y-0 left-[6px] right-0 flex flex-col items-center justify-center gap-1.5 px-2 text-center"
              style={{
                background: `linear-gradient(155deg, ${book.spineColor} 0%, rgba(0,0,0,0.42) 100%)`,
              }}
            >
              <span
                className="absolute inset-x-2 top-2 h-px opacity-70"
                style={{ backgroundColor: book.spineAccent }}
              />
              <span
                className="font-display text-[11px] font-semibold leading-tight"
                style={{ color: book.spineTextColor, display: '-webkit-box', WebkitLineClamp: 4, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}
              >
                {book.title}
              </span>
              <span
                className="font-sans text-[7.5px] font-semibold uppercase tracking-wide opacity-75"
                style={{ color: book.spineTextColor }}
              >
                {book.author}
              </span>
              <span
                className="absolute inset-x-2 bottom-2 h-px opacity-70"
                style={{ backgroundColor: book.spineAccent }}
              />
            </div>
          )}
          <span
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'linear-gradient(90deg, rgba(255,255,255,0.2) 0%, transparent 16%, transparent 80%, rgba(0,0,0,0.28) 100%)',
            }}
          />
        </div>

        {/* Açık kitap için sıcak kenar ışığı */}
        {isActive ? (
          <span
            className="pointer-events-none absolute inset-0 rounded-[2px_2px_3px_3px]"
            style={{ boxShadow: '0 0 0 1px rgba(255,205,140,0.45), 0 14px 26px -8px rgba(0,0,0,0.65)' }}
            aria-hidden="true"
          />
        ) : null}
      </motion.div>
    </div>
  );
}
