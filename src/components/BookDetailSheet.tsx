// Kitap detay sayfası: kapak, bilgiler, durum, puan, notlar, alıntılar, sırt rengi ve raf.
import { useRef, useState, type ChangeEvent } from 'react';
import { Camera, ImagePlus, LoaderCircle, Plus, Trash2 } from 'lucide-react';
import type { BookItem, BookStatus, Bookcase } from '../types/library';
import { deleteItem, moveItemToShelf, saveCoverBlob, updateBook } from '../db/database';
import { useCoverUrl } from '../hooks/useCoverUrl';
import { compressImageToBlob, extractSpinePaletteFromBlob } from '../utils/coverUtils';
import { buildCoverCandidates, fetchCoverBlob, lookupByIsbn, searchBooks } from '../services/openLibrary';
import { isValidIsbn } from '../utils/bookGeometry';
import { DuplicateBookError, findDuplicateBook, formatBookLocation } from '../utils/bookDuplicate';
import {
  CLOTH_SWATCHES,
  STATUS_LABELS,
  STATUS_ORDER,
  clampRating,
  fromDateInputValue,
  paletteForCloth,
  toDateInputValue,
} from '../utils/bookUi';
import { Sheet } from './Sheet';
import { StarRating } from './StarRating';
import {
  dangerButtonClass,
  dangerSolidButtonClass,
  fieldClass,
  ghostButtonClass,
  labelClass,
  primaryButtonClass,
  quietButtonClass,
  sectionTitleClass,
} from './formStyles';

interface BookDetailSheetProps {
  book: BookItem | null;
  bookcases: readonly Bookcase[];
  existingBooks: readonly BookItem[];
  onClose: () => void;
  onDeleted: () => void;
}

interface BookDraft {
  title: string;
  author: string;
  pages: string;
  publishedYear: string;
  isbn: string;
  status: BookStatus;
  rating: number;
  finishedDate: string;
  summary: string;
  notes: string;
  quotes: string[];
  spineColor: string;
  spineAccent: string;
  spineTextColor: string;
  bookcaseId: string;
  shelfIndex: number;
}

function createDraft(book: BookItem): BookDraft {
  return {
    title: book.title,
    author: book.author,
    pages: String(book.pages),
    publishedYear: book.publishedYear ? String(book.publishedYear) : '',
    isbn: book.isbn ?? '',
    status: book.status,
    rating: book.rating,
    finishedDate: toDateInputValue(book.finishedAt),
    summary: book.summary,
    notes: book.notes,
    quotes: [...book.quotes],
    spineColor: book.spineColor,
    spineAccent: book.spineAccent,
    spineTextColor: book.spineTextColor,
    bookcaseId: book.bookcaseId,
    shelfIndex: book.shelfIndex,
  };
}

export function BookDetailSheet({
  book,
  bookcases,
  existingBooks,
  onClose,
  onDeleted,
}: BookDetailSheetProps) {
  const lastBookRef = useRef<BookItem | null>(null);
  if (book) lastBookRef.current = book;
  const shown = book ?? lastBookRef.current;

  return (
    <Sheet
      open={book !== null}
      onClose={onClose}
      title="Kitap detayı"
      subtitle={shown ? `${shown.title} — ${shown.author}` : undefined}
      size="lg"
    >
      {shown ? (
        <BookDetailForm
          key={shown.id}
          book={shown}
          bookcases={bookcases}
          existingBooks={existingBooks}
          onClose={onClose}
          onDeleted={onDeleted}
        />
      ) : null}
    </Sheet>
  );
}

interface BookDetailFormProps {
  book: BookItem;
  bookcases: readonly Bookcase[];
  existingBooks: readonly BookItem[];
  onClose: () => void;
  onDeleted: () => void;
}

function BookDetailForm({ book, bookcases, existingBooks, onClose, onDeleted }: BookDetailFormProps) {
  const [draft, setDraft] = useState<BookDraft>(() => createDraft(book));
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState('');
  const [error, setError] = useState('');
  const [coverBusy, setCoverBusy] = useState(false);
  const [coverNotice, setCoverNotice] = useState('');
  const [fetchingCover, setFetchingCover] = useState(false);
  const [quoteInput, setQuoteInput] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const coverSrc = useCoverUrl(book.coverBlobId, book.coverUrl);

  const selectedBookcase = bookcases.find((entry) => entry.id === draft.bookcaseId) ?? bookcases[0];
  const shelfCount = selectedBookcase?.shelfCount ?? 4;
  const duplicateBook = findDuplicateBook(
    existingBooks,
    { title: draft.title, author: draft.author, isbn: draft.isbn },
    book.id,
  );
  const duplicateMessage = duplicateBook
    ? `Bu kitap zaten ${formatBookLocation(duplicateBook, bookcases)} konumunda var.`
    : '';

  const patchDraft = (patch: Partial<BookDraft>) => {
    setDraft((previous) => ({ ...previous, ...patch }));
    setSavedNotice('');
  };

  const applyCoverBlob = async (blob: Blob) => {
    const palette = await extractSpinePaletteFromBlob(blob);
    const coverId = book.coverBlobId ?? `cover-${book.id}`;
    await saveCoverBlob(coverId, blob);
    await updateBook(book.id, { coverBlobId: coverId, ...palette });
    patchDraft(palette);
  };

  const handleCoverFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || coverBusy) return;
    setCoverBusy(true);
    setCoverNotice('');
    setError('');
    try {
      const compressed = await compressImageToBlob(file);
      await applyCoverBlob(compressed);
      setCoverNotice('Kapak güncellendi, sırt rengi kapağa göre yenilendi.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Kapak yüklenemedi.');
    } finally {
      setCoverBusy(false);
    }
  };

  const handleFetchCover = async () => {
    if (fetchingCover) return;
    setFetchingCover(true);
    setCoverNotice('');
    setError('');
    try {
      const isbn = book.isbn?.trim();
      let candidates: string[] = isbn ? buildCoverCandidates({ isbn }) : [];
      if (isbn && isValidIsbn(isbn)) {
        const lookup = await lookupByIsbn(isbn);
        if (lookup) candidates = [...lookup.coverCandidates, ...candidates];
      }
      if (candidates.length === 0) {
        const results = await searchBooks(`${book.title} ${book.author}`.trim());
        const firstWithCover = results.find((result) => result.coverUrl || result.coverId);
        if (firstWithCover) {
          candidates = buildCoverCandidates({ isbn: firstWithCover.isbns[0], coverId: firstWithCover.coverId });
        }
      }
      const blob = candidates.length > 0 ? await fetchCoverBlob(candidates) : null;
      if (!blob) {
        setCoverNotice('Open Library’de bu kitap için kapak bulunamadı.');
        return;
      }
      await applyCoverBlob(blob);
      setCoverNotice('Kapak Open Library’den eklendi.');
    } catch {
      setCoverNotice('Kapak aranırken bağlantı sorunu oluştu. İnternetini kontrol et.');
    } finally {
      setFetchingCover(false);
    }
  };

  const handleAddQuote = () => {
    const clean = quoteInput.trim();
    if (!clean) return;
    patchDraft({ quotes: [...draft.quotes, clean] });
    setQuoteInput('');
  };

  const handleRemoveQuote = (index: number) => {
    patchDraft({ quotes: draft.quotes.filter((_, quoteIndex) => quoteIndex !== index) });
  };

  const handleSave = async () => {
    if (saving) return;
    setError('');
    setSavedNotice('');
    const title = draft.title.trim();
    const author = draft.author.trim();
    if (!title) {
      setError('Kitap adı boş olamaz.');
      return;
    }
    if (!author) {
      setError('Yazar adı boş olamaz.');
      return;
    }
    const pages = Number.parseInt(draft.pages, 10);
    if (!Number.isInteger(pages) || pages < 1 || pages > 20_000) {
      setError('Sayfa sayısı 1 ile 20000 arasında olmalı.');
      return;
    }
    let publishedYear: number | undefined;
    if (draft.publishedYear.trim().length > 0) {
      const year = Number.parseInt(draft.publishedYear, 10);
      if (!Number.isInteger(year) || year < 1 || year > 3000) {
        setError('Yayın yılı geçerli bir sayı olmalı.');
        return;
      }
      publishedYear = year;
    }

    const duplicate = findDuplicateBook(
      existingBooks,
      { title, author, isbn: draft.isbn.trim() || undefined },
      book.id,
    );
    if (duplicate) {
      setError(`Bu kitap zaten ${formatBookLocation(duplicate, bookcases)} konumunda var.`);
      return;
    }

    let finishedAt = fromDateInputValue(draft.finishedDate);
    if (draft.status === 'read' && !finishedAt) finishedAt = new Date().toISOString();

    setSaving(true);
    try {
      const targetBookcase = bookcases.find((entry) => entry.id === draft.bookcaseId);
      if (targetBookcase && (targetBookcase.id !== book.bookcaseId || draft.shelfIndex !== book.shelfIndex)) {
        await moveItemToShelf(
          book.id,
          targetBookcase.id,
          Math.min(draft.shelfIndex, targetBookcase.shelfCount - 1),
        );
      }
      await updateBook(book.id, {
        title,
        author,
        pages,
        publishedYear,
        isbn: draft.isbn.trim() || undefined,
        status: draft.status,
        rating: clampRating(draft.rating),
        finishedAt,
        summary: draft.summary.trim(),
        notes: draft.notes.trim(),
        quotes: draft.quotes.map((quote) => quote.trim()).filter((quote) => quote.length > 0),
        spineColor: draft.spineColor,
        spineAccent: draft.spineAccent,
        spineTextColor: draft.spineTextColor,
      });
      setSavedNotice('Değişiklikler kaydedildi.');
    } catch (cause) {
      if (cause instanceof DuplicateBookError) {
        setError(`Bu kitap zaten ${formatBookLocation(cause.existingBook, bookcases)} konumunda var.`);
      } else {
        setError(cause instanceof Error ? cause.message : 'Kayıt sırasında bir sorun oluştu.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (deleting) return;
    setDeleting(true);
    setError('');
    try {
      await deleteItem(book.id);
      onDeleted();
      onClose();
    } catch {
      setError('Kitap silinemedi. Tekrar dene.');
      setDeleting(false);
    }
  };

  const isBusy = saving || deleting;

  return (
    <div className="pb-1">
      {error && error !== duplicateMessage ? (
        <p role="alert" className="mb-3 rounded-xl border border-wine/40 bg-wine/10 px-3 py-2 text-xs font-medium text-wine">
          {error}
        </p>
      ) : null}
      {duplicateMessage ? (
        <p
          role="alert"
          data-duplicate-warning="detail"
          className="mb-3 rounded-xl border border-wine/40 bg-wine/10 px-3 py-2 text-xs font-medium text-wine"
        >
          {duplicateMessage}
        </p>
      ) : null}

      <div className="flex flex-col gap-4 sm:flex-row sm:gap-6">
        {/* Kapak sütunu */}
        <div className="mx-auto w-[150px] shrink-0 sm:mx-0 sm:w-[176px]">
          <div
            className="relative aspect-[2/3] w-full overflow-hidden rounded-[4px_10px_10px_4px] border border-frame-line shadow-[0_16px_30px_-16px_rgba(0,0,0,0.55)]"
            style={{ backgroundColor: draft.spineColor }}
          >
            {coverSrc ? (
              <img src={coverSrc} alt={`${book.title} kapak görseli`} className="h-full w-full object-cover" draggable={false} />
            ) : (
              <div
                className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-3 text-center"
                style={{
                  background: `linear-gradient(150deg, ${draft.spineColor} 0%, rgba(0,0,0,0.4) 100%)`,
                  color: draft.spineTextColor,
                }}
              >
                <span
                  className="absolute inset-[8px] rounded-[3px] border"
                  style={{ borderColor: draft.spineAccent, opacity: 0.75 }}
                  aria-hidden="true"
                />
                <span className="absolute inset-x-[14px] top-[16px] h-px" style={{ backgroundColor: draft.spineAccent }} aria-hidden="true" />
                <span className="font-display text-base font-semibold leading-tight sm:text-lg">{draft.title || book.title}</span>
                <span className="text-[10px] font-semibold uppercase tracking-wider opacity-80">{draft.author || book.author}</span>
                <span className="absolute inset-x-[14px] bottom-[16px] h-px" style={{ backgroundColor: draft.spineAccent }} aria-hidden="true" />
              </div>
            )}
            <label
              className={`absolute inset-x-1.5 bottom-1.5 flex cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#11161f]/82 px-2 py-2 text-[11px] font-semibold text-[#f7f1e5] transition-colors hover:bg-[#11161f]/95 ${coverBusy ? 'pointer-events-none opacity-70' : ''}`}
            >
              {coverBusy ? (
                <LoaderCircle size={13} className="animate-spin" aria-hidden="true" />
              ) : (
                <Camera size={13} aria-hidden="true" />
              )}
              {coverBusy ? 'Kapak işleniyor…' : 'Kapağı değiştir'}
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="sr-only"
                onChange={handleCoverFile}
                disabled={coverBusy}
              />
            </label>
          </div>

          <div className="mt-2.5 flex flex-col gap-1.5">
            <label className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-frame-line bg-paper px-2.5 py-1.5 text-[11px] font-semibold text-ink transition-colors hover:border-brass">
              <ImagePlus size={13} aria-hidden="true" />
              Galeriden seç
              <input
                type="file"
                accept="image/*"
                className="sr-only"
                onChange={handleCoverFile}
                disabled={coverBusy}
              />
            </label>
            {!coverSrc ? (
              <button
                type="button"
                onClick={handleFetchCover}
                disabled={fetchingCover || coverBusy}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-frame-line bg-paper px-2.5 py-1.5 text-[11px] font-semibold text-ink transition-colors hover:border-brass disabled:opacity-55"
              >
                {fetchingCover ? (
                  <LoaderCircle size={13} className="animate-spin" aria-hidden="true" />
                ) : null}
                {fetchingCover ? 'Kapak aranıyor…' : 'Open Library’den kapak bul'}
              </button>
            ) : null}
            {coverNotice ? (
              <p aria-live="polite" className="text-[11px] leading-snug text-ink-muted">
                {coverNotice}
              </p>
            ) : null}
          </div>
        </div>

        {/* Temel bilgiler */}
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <label className="block">
            <span className={labelClass}>Kitap adı</span>
            <input
              type="text"
              value={draft.title}
              onChange={(event) => patchDraft({ title: event.target.value })}
              className={`${fieldClass} font-display font-semibold`}
              disabled={isBusy}
            />
          </label>
          <label className="block">
            <span className={labelClass}>Yazar</span>
            <input
              type="text"
              value={draft.author}
              onChange={(event) => patchDraft({ author: event.target.value })}
              className={fieldClass}
              disabled={isBusy}
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className={labelClass}>Sayfa sayısı</span>
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={20000}
                value={draft.pages}
                onChange={(event) => patchDraft({ pages: event.target.value })}
                className={fieldClass}
                disabled={isBusy}
              />
            </label>
            <label className="block">
              <span className={labelClass}>Yayın yılı</span>
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={3000}
                value={draft.publishedYear}
                onChange={(event) => patchDraft({ publishedYear: event.target.value })}
                placeholder="Örn. 1984"
                className={fieldClass}
                disabled={isBusy}
              />
            </label>
          </div>
          <label className="block">
            <span className={labelClass}>ISBN</span>
            <input
              type="text"
              inputMode="numeric"
              value={draft.isbn}
              onChange={(event) => patchDraft({ isbn: event.target.value })}
              placeholder="978..."
              className={fieldClass}
              disabled={isBusy}
            />
          </label>

          <div>
            <span className={labelClass}>Okuma durumu</span>
            <div
              className="grid grid-cols-3 gap-1 rounded-xl border border-frame-line bg-paper p-1"
              role="group"
              aria-label="Okuma durumu"
            >
              {STATUS_ORDER.map((status) => (
                <button
                  key={status}
                  type="button"
                  aria-pressed={draft.status === status}
                  onClick={() => patchDraft({ status })}
                  className={`rounded-lg px-2 py-1.5 text-xs font-semibold transition-colors ${
                    draft.status === status
                      ? 'bg-shelf text-paper-bright shadow-sm'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  {STATUS_LABELS[status]}
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className={labelClass}>Puan</span>
            <StarRating
              value={draft.rating}
              size={22}
              interactive
              onChange={(rating) => patchDraft({ rating })}
              label="Kitap puanı"
            />
          </div>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="block">
          <span className={labelClass}>Bitirme tarihi</span>
          <input
            type="date"
            value={draft.finishedDate}
            onChange={(event) => patchDraft({ finishedDate: event.target.value })}
            className={fieldClass}
            disabled={isBusy}
          />
        </label>
        <div>
          <span className={labelClass}>Raf yeri</span>
          <div className="grid grid-cols-2 gap-2">
            <select
              aria-label="Kitaplık seçimi"
              value={draft.bookcaseId}
              onChange={(event) => {
                const nextBookcase = bookcases.find((entry) => entry.id === event.target.value);
                patchDraft({
                  bookcaseId: event.target.value,
                  shelfIndex: Math.min(draft.shelfIndex, (nextBookcase?.shelfCount ?? 4) - 1),
                });
              }}
              className={`${fieldClass} py-[7px]`}
              disabled={isBusy}
            >
              {bookcases.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name}
                </option>
              ))}
            </select>
            <div className="grid grid-cols-4 gap-1" role="group" aria-label="Raf seçimi">
              {Array.from({ length: shelfCount }, (_, shelfIndex) => (
                <button
                  key={shelfIndex}
                  type="button"
                  aria-pressed={draft.shelfIndex === shelfIndex}
                  aria-label={`${shelfIndex + 1}. raf`}
                  onClick={() => patchDraft({ shelfIndex })}
                  className={`rounded-lg border px-1 py-1.5 text-xs font-semibold transition-colors ${
                    draft.shelfIndex === shelfIndex
                      ? 'border-transparent bg-shelf text-paper-bright'
                      : 'border-frame-line bg-paper text-ink-muted hover:text-ink'
                  }`}
                >
                  {shelfIndex + 1}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="mt-4">
        <span className={labelClass}>Sırt rengi</span>
        <div className="flex flex-wrap items-center gap-2">
          {CLOTH_SWATCHES.map((swatch) => {
            const selected = draft.spineColor.toUpperCase() === swatch.color.toUpperCase();
            return (
              <button
                key={swatch.color}
                type="button"
                aria-label={swatch.name}
                aria-pressed={selected}
                title={swatch.name}
                onClick={() => patchDraft(paletteForCloth(swatch.color))}
                className={`size-8 rounded-full border-2 transition-transform hover:scale-110 ${
                  selected ? 'border-brass ring-2 ring-brass/40 ring-offset-2 ring-offset-paper-bright' : 'border-black/15'
                }`}
                style={{ backgroundColor: swatch.color }}
              />
            );
          })}
          <label
            className="relative inline-flex size-8 cursor-pointer items-center justify-center overflow-hidden rounded-full border-2 border-dashed border-frame-line text-[10px] font-bold text-ink-muted transition-colors hover:border-brass hover:text-ink"
            title="Özel renk"
          >
            <Plus size={12} aria-hidden="true" />
            <input
              type="color"
              value={draft.spineColor}
              onChange={(event) => patchDraft(paletteForCloth(event.target.value))}
              aria-label="Özel sırt rengi"
              className="absolute inset-0 size-full cursor-pointer opacity-0"
            />
          </label>
        </div>
      </div>

      <div className="mt-5">
        <h3 className={sectionTitleClass}>Okuma notları</h3>
        <div className="mt-2.5 flex flex-col gap-3">
          <label className="block">
            <span className={labelClass}>Kısa özet</span>
            <textarea
              rows={3}
              value={draft.summary}
              onChange={(event) => patchDraft({ summary: event.target.value })}
              className={`${fieldClass} resize-y leading-relaxed`}
              placeholder="Kitabı birkaç cümleyle anlat."
              disabled={isBusy}
            />
          </label>
          <label className="block">
            <span className={labelClass}>Kişisel notların</span>
            <textarea
              rows={3}
              value={draft.notes}
              onChange={(event) => patchDraft({ notes: event.target.value })}
              className={`${fieldClass} resize-y leading-relaxed`}
              placeholder="Aklında kalanlar, çıkarımların…"
              disabled={isBusy}
            />
          </label>

          <div>
            <span className={labelClass}>Sevdiğin alıntılar</span>
            {draft.quotes.length > 0 ? (
              <ul className="mb-2 flex flex-col gap-1.5">
                {draft.quotes.map((quote, index) => (
                  <li
                    key={`${index}-${quote.slice(0, 12)}`}
                    className="flex items-start gap-2 rounded-xl border border-frame-line bg-paper px-3 py-2"
                  >
                    <p className="min-w-0 flex-1 font-display text-[13px] italic leading-relaxed text-ink">
                      “{quote}”
                    </p>
                    <button
                      type="button"
                      onClick={() => handleRemoveQuote(index)}
                      aria-label="Alıntıyı sil"
                      className="flex size-7 shrink-0 items-center justify-center rounded-lg text-ink-muted transition-colors hover:bg-wine/10 hover:text-wine"
                    >
                      <Trash2 size={14} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mb-2 text-xs text-ink-muted">Henüz alıntı eklenmedi.</p>
            )}
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={quoteInput}
                onChange={(event) => setQuoteInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    handleAddQuote();
                  }
                }}
                placeholder="Yeni alıntı yaz"
                aria-label="Yeni alıntı"
                className={fieldClass}
                disabled={isBusy}
              />
              <button
                type="button"
                onClick={handleAddQuote}
                disabled={!quoteInput.trim() || isBusy}
                className={`${ghostButtonClass} shrink-0 px-3 py-2 text-xs`}
              >
                <Plus size={14} aria-hidden="true" />
                Ekle
              </button>
            </div>
          </div>
        </div>
      </div>

      {savedNotice ? (
        <p
          aria-live="polite"
          className="mt-4 rounded-xl border border-brass/40 bg-amber-soft px-3 py-2 text-xs font-semibold text-ink"
        >
          {savedNotice}
        </p>
      ) : null}

      <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-frame-line/70 pt-4">
        <button
          type="button"
          onClick={handleSave}
          disabled={isBusy || Boolean(duplicateBook)}
          className={`${primaryButtonClass} min-w-[168px] flex-1 sm:flex-none`}
        >
          {saving ? <LoaderCircle size={15} className="animate-spin" aria-hidden="true" /> : null}
          {saving ? 'Kaydediliyor…' : 'Değişiklikleri kaydet'}
        </button>
        <button type="button" onClick={onClose} className={ghostButtonClass}>
          Kapat
        </button>

        <div className="ml-auto flex items-center gap-1.5">
          {confirmDelete ? (
            <>
              <button
                type="button"
                onClick={handleDelete}
                disabled={deleting}
                className={dangerSolidButtonClass}
              >
                {deleting ? 'Siliniyor…' : 'Emin misin? Sil'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                disabled={deleting}
                className={quietButtonClass}
              >
                Vazgeç
              </button>
            </>
          ) : (
            <button type="button" onClick={() => setConfirmDelete(true)} className={dangerButtonClass}>
              <Trash2 size={15} aria-hidden="true" />
              Kitabı sil
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
