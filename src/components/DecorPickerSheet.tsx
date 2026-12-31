// Süs seçici: on bir dekor öğesini görsel ızgarayla sunar ve rafa ekletir.
import { useEffect, useState } from 'react';
import { LoaderCircle, Plus, Trash2 } from 'lucide-react';
import {
  isDecorItem,
  type Bookcase,
  type DecorItem,
  type DecorType,
  type ShelfItem,
} from '../types/library';
import { db, deleteItem } from '../db/database';
import { DECOR_CATALOG, DecorItemView, getDecorMeta } from './DecorSvg';
import { Sheet } from './Sheet';
import { primaryButtonClass, quietButtonClass } from './formStyles';

interface DecorPickerSheetProps {
  open: boolean;
  onClose: () => void;
  bookcases: readonly Bookcase[];
  activeBookcaseId: string;
  items: readonly ShelfItem[];
  evening: boolean;
}

function createDecorId(): string {
  const uuid = globalThis.crypto?.randomUUID?.();
  if (uuid) return `decor-${uuid}`;
  return `decor-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function DecorPickerSheet({
  open,
  onClose,
  bookcases,
  activeBookcaseId,
  items,
  evening,
}: DecorPickerSheetProps) {
  const bookcase = bookcases.find((entry) => entry.id === activeBookcaseId) ?? bookcases[0];
  const shelfCount = bookcase?.shelfCount ?? 4;

  const [selectedType, setSelectedType] = useState<DecorType | null>(null);
  const [selectedShelf, setSelectedShelf] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setSelectedType(null);
    setSelectedShelf(0);
    setMessage('');
    setError('');
  }, [open, activeBookcaseId]);

  useEffect(() => {
    if (selectedShelf >= shelfCount) setSelectedShelf(0);
  }, [shelfCount, selectedShelf]);

  const placedDecor = bookcase
    ? items
        .filter((item): item is DecorItem => isDecorItem(item) && item.bookcaseId === bookcase.id)
        .sort((left, right) => left.shelfIndex - right.shelfIndex || left.order - right.order || left.id.localeCompare(right.id))
    : [];

  const handleAdd = async () => {
    if (!selectedType || !bookcase || busy) return;
    setBusy(true);
    setMessage('');
    setError('');
    try {
      const shelfItems = items.filter(
        (item) => item.bookcaseId === bookcase.id && item.shelfIndex === selectedShelf,
      );
      const order = shelfItems.reduce((highest, item) => Math.max(highest, item.order), -1) + 1;
      const decor: DecorItem = {
        kind: 'decor',
        id: createDecorId(),
        bookcaseId: bookcase.id,
        shelfIndex: selectedShelf,
        order,
        decorType: selectedType,
      };
      await db.items.add(decor);
      setMessage(`${getDecorMeta(selectedType).name} ${selectedShelf + 1}. rafa eklendi.`);
    } catch {
      setError('Süs rafa eklenemedi. Tekrar dene.');
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async (item: DecorItem) => {
    setMessage('');
    setError('');
    try {
      await deleteItem(item.id);
      setMessage(`${getDecorMeta(item.decorType).name} kaldırıldı.`);
    } catch {
      setError('Süs kaldırılamadı. Tekrar dene.');
    }
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Rafları süsle"
      subtitle={bookcase ? `${bookcase.name} için süs seç` : 'Süs seç'}
      size="lg"
    >
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {DECOR_CATALOG.map((meta) => {
          const selected = selectedType === meta.type;
          return (
            <button
              key={meta.type}
              type="button"
              aria-pressed={selected}
              aria-label={`${meta.name}: ${meta.description}`}
              title={meta.description}
              onClick={() => {
                setSelectedType(meta.type);
                setMessage('');
              }}
              className={`flex flex-col items-center gap-1.5 rounded-2xl border p-2 text-center transition-colors ${
                selected
                  ? 'border-brass bg-amber-soft/50 ring-1 ring-brass'
                  : 'border-frame-line bg-paper hover:border-brass/70'
              }`}
            >
              <span
                className="flex h-[96px] w-full items-end justify-center overflow-hidden rounded-xl px-1"
                style={{
                  background: evening
                    ? 'linear-gradient(180deg, #0d121a 0%, #1c2430 100%)'
                    : 'linear-gradient(180deg, #151b25 0%, #232c3a 100%)',
                }}
              >
                <span className="block origin-bottom scale-[0.8]">
                  <DecorItemView type={meta.type} evening={evening} interactive={false} />
                </span>
              </span>
              <span className="text-xs font-semibold leading-tight text-ink">{meta.name}</span>
            </button>
          );
        })}
      </div>

      <div className="mt-4 rounded-2xl border border-frame-line bg-paper p-3">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-ink-muted">Raf</span>
            <div className="flex items-center gap-1" role="group" aria-label="Süs için raf seçimi">
              {Array.from({ length: shelfCount }, (_, shelfIndex) => (
                <button
                  key={shelfIndex}
                  type="button"
                  aria-pressed={selectedShelf === shelfIndex}
                  aria-label={`${shelfIndex + 1}. raf`}
                  onClick={() => setSelectedShelf(shelfIndex)}
                  className={`min-w-9 rounded-lg border px-2 py-1.5 text-xs font-semibold transition-colors ${
                    selectedShelf === shelfIndex
                      ? 'border-transparent bg-shelf text-paper-bright'
                      : 'border-frame-line bg-paper-bright text-ink-muted hover:text-ink'
                  }`}
                >
                  {shelfIndex + 1}. raf
                </button>
              ))}
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleAdd()}
            disabled={!selectedType || busy || !bookcase}
            className={`${primaryButtonClass} sm:min-w-[128px]`}
          >
            {busy ? (
              <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />
            ) : (
              <Plus size={15} aria-hidden="true" />
            )}
            {selectedType ? `${getDecorMeta(selectedType).name} ekle` : 'Rafa ekle'}
          </button>
        </div>
        {message ? (
          <p aria-live="polite" className="mt-2 text-xs font-medium text-ink-muted">
            {message}
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="mt-2 text-xs font-medium text-wine">
            {error}
          </p>
        ) : null}
      </div>

      <div className="mt-5">
        <h3 className="font-display text-base font-semibold tracking-tight text-ink">
          Bu kitaplıktaki süsler
        </h3>
        {placedDecor.length === 0 ? (
          <p className="mt-2 text-xs leading-relaxed text-ink-muted">
            Bu kitaplıkta henüz süs yok. Yukarıdan bir süs seçip rafa ekle.
          </p>
        ) : (
          <ul className="mt-2 flex flex-col divide-y divide-frame-line/70 overflow-hidden rounded-2xl border border-frame-line bg-paper">
            {placedDecor.map((item) => {
              const meta = getDecorMeta(item.decorType);
              return (
                <li key={item.id} className="flex items-center gap-3 px-3 py-2">
                  <span
                    className="flex h-12 w-11 shrink-0 items-end justify-center overflow-hidden rounded-lg"
                    style={{ background: 'linear-gradient(180deg, #151b25 0%, #232c3a 100%)' }}
                    aria-hidden="true"
                  >
                    <span className="block origin-bottom scale-[0.38]">
                      <DecorItemView type={item.decorType} evening={evening} interactive={false} />
                    </span>
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-ink">{meta.name}</p>
                    <p className="text-[11px] text-ink-muted">{item.shelfIndex + 1}. raf</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleRemove(item)}
                    className={`${quietButtonClass} hover:bg-wine/10 hover:text-wine`}
                    aria-label={`${meta.name} süsünü kaldır`}
                  >
                    <Trash2 size={13} aria-hidden="true" />
                    Kaldır
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

    </Sheet>
  );
}
