// Kitap ekleme sayfası: Open Library araması, barkod/ISBN taraması ve elle giriş.
import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Camera,
  CameraOff,
  ChevronRight,
  ImagePlus,
  LoaderCircle,
  Pencil,
  ScanBarcode,
  Search,
  Zap,
} from 'lucide-react';
import type { BookItem, BookStatus, Bookcase } from '../types/library';
import { addBook, deleteCoverBlob, saveCoverBlob } from '../db/database';
import {
  buildCoverCandidates,
  fetchCoverBlob,
  fetchWorkSummary,
  lookupByIsbn,
  searchBooks,
  type OpenLibrarySearchResult,
} from '../services/openLibrary';
import { calculateBookHeight, isValidIsbn, normalizeIsbn } from '../utils/bookGeometry';
import {
  DuplicateBookError,
  findDuplicateBook,
  formatBookLocation,
} from '../utils/bookDuplicate';
import { compressImageToBlob, extractSpinePaletteFromBlob, FALLBACK_SPINE_PALETTE } from '../utils/coverUtils';
import { STATUS_LABELS, STATUS_ORDER, clampRating } from '../utils/bookUi';
import { Sheet } from './Sheet';
import { StarRating } from './StarRating';
import {
  fieldClass,
  ghostButtonClass,
  labelClass,
  primaryButtonClass,
  quietButtonClass,
} from './formStyles';

type AddTab = 'search' | 'isbn' | 'manual';

interface AddBookSheetProps {
  open: boolean;
  onClose: () => void;
  bookcases: readonly Bookcase[];
  existingBooks: readonly BookItem[];
  defaultBookcaseId: string;
  defaultShelfIndex?: number;
  onOpenExistingBook: (book: BookItem) => void;
}

interface NewBookDraft {
  title: string;
  author: string;
  pages: string;
  publishedYear: string;
  isbn: string;
  summary: string;
  notes: string;
  status: BookStatus;
  rating: number;
  bookcaseId: string;
  shelfIndex: number;
  spineColor: string;
  spineAccent: string;
  spineTextColor: string;
  heightSeed: string;
}

interface PendingCover {
  blob: Blob;
  url: string;
}

function createLocalId(): string {
  const uuid = globalThis.crypto?.randomUUID?.();
  if (uuid) return uuid;
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function emptyDraft(bookcaseId: string, shelfIndex: number): NewBookDraft {
  return {
    title: '',
    author: '',
    pages: '',
    publishedYear: '',
    isbn: '',
    summary: '',
    notes: '',
    status: 'want',
    rating: 0,
    bookcaseId,
    shelfIndex,
    ...FALLBACK_SPINE_PALETTE,
    heightSeed: createLocalId(),
  };
}

/** Geçici kapak Blob'u için Object URL üretir ve her zaman serbest bırakır. */
function usePendingCover() {
  const [cover, setCoverState] = useState<PendingCover | null>(null);
  const ref = useRef<PendingCover | null>(null);

  const replace = useCallback((blob: Blob | null) => {
    if (ref.current) URL.revokeObjectURL(ref.current.url);
    const next = blob ? { blob, url: URL.createObjectURL(blob) } : null;
    ref.current = next;
    setCoverState(next);
  }, []);

  useEffect(
    () => () => {
      if (ref.current) URL.revokeObjectURL(ref.current.url);
      ref.current = null;
    },
    [],
  );

  return { cover, replace };
}

/* ——— Barkod dedektörü ——— */

interface DetectedCode {
  rawValue: string;
}

interface BarcodeDetectorLike {
  detect(source: CanvasImageSource): Promise<DetectedCode[]>;
}

interface BarcodeDetectorCtor {
  new (options?: { formats?: string[] }): BarcodeDetectorLike;
  getSupportedFormats?: () => Promise<string[]>;
}

const BARCODE_FORMATS = ['ean_13', 'ean_8'];
let polyfillDetectorPromise: Promise<BarcodeDetectorCtor | null> | null = null;

function loadPolyfillDetector(): Promise<BarcodeDetectorCtor | null> {
  if (!polyfillDetectorPromise) {
    polyfillDetectorPromise = import('barcode-detector/ponyfill')
      .then((module) => module.BarcodeDetector as unknown as BarcodeDetectorCtor)
      .catch(() => null);
  }
  return polyfillDetectorPromise;
}

/** Önce tarayıcının yerel dedektörünü dener, yoksa barcode-detector yedekini yükler. */
async function createBarcodeDetector(): Promise<BarcodeDetectorLike | null> {
  const nativeCtor = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
  if (nativeCtor) {
    try {
      if (typeof nativeCtor.getSupportedFormats === 'function') {
        const supported = await nativeCtor.getSupportedFormats();
        const usable = BARCODE_FORMATS.filter((format) => supported.includes(format));
        if (usable.length > 0) return new nativeCtor({ formats: usable });
      } else {
        return new nativeCtor({ formats: BARCODE_FORMATS });
      }
    } catch {
      // Yerel dedektör açılamadı. Yedek dedektörü dene.
    }
  }
  const PolyfillCtor = await loadPolyfillDetector();
  if (!PolyfillCtor) return null;
  try {
    return new PolyfillCtor({ formats: BARCODE_FORMATS });
  } catch {
    return null;
  }
}

/* ——— Alan formu ——— */

interface BookFieldsProps {
  draft: NewBookDraft;
  onChange: (patch: Partial<NewBookDraft>) => void;
  bookcases: readonly Bookcase[];
  coverPreview: string | null;
  showCoverPicker?: boolean;
  coverBusy?: boolean;
  onCoverFile?: (event: ChangeEvent<HTMLInputElement>) => void;
  disabled?: boolean;
}

function BookFields({
  draft,
  onChange,
  bookcases,
  coverPreview,
  showCoverPicker = false,
  coverBusy = false,
  onCoverFile,
  disabled = false,
}: BookFieldsProps) {
  const selectedBookcase = bookcases.find((entry) => entry.id === draft.bookcaseId) ?? bookcases[0];
  const shelfCount = selectedBookcase?.shelfCount ?? 4;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-4 sm:flex-row sm:gap-5">
        {/* Kapak alanı */}
        <div className="mx-auto w-[124px] shrink-0 sm:mx-0 sm:w-[136px]">
          <div
            className="relative aspect-[2/3] w-full overflow-hidden rounded-[3px_8px_8px_3px] border border-frame-line shadow-[0_14px_24px_-14px_rgba(0,0,0,0.5)]"
            style={{ backgroundColor: draft.spineColor }}
          >
            {coverPreview ? (
              <img src={coverPreview} alt="Seçilen kapak önizlemesi" className="h-full w-full object-cover" draggable={false} />
            ) : (
              <div
                className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 px-2.5 text-center"
                style={{
                  background: `linear-gradient(150deg, ${draft.spineColor} 0%, rgba(0,0,0,0.4) 100%)`,
                  color: draft.spineTextColor,
                }}
              >
                <span
                  className="absolute inset-[6px] rounded-[2px] border"
                  style={{ borderColor: draft.spineAccent, opacity: 0.7 }}
                  aria-hidden="true"
                />
                <span className="font-display text-[12px] font-semibold leading-tight">
                  {draft.title.trim() || 'Kitap adı'}
                </span>
                <span className="text-[8px] font-semibold uppercase tracking-wider opacity-75">
                  {draft.author.trim() || 'Yazar'}
                </span>
              </div>
            )}
          </div>
          {showCoverPicker ? (
            <div className="mt-2 flex flex-col gap-1.5">
              <label
                className={`inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-frame-line bg-paper px-2 py-1.5 text-[11px] font-semibold text-ink transition-colors hover:border-brass ${coverBusy ? 'pointer-events-none opacity-60' : ''}`}
              >
                {coverBusy ? (
                  <LoaderCircle size={13} className="animate-spin" aria-hidden="true" />
                ) : (
                  <Camera size={13} aria-hidden="true" />
                )}
                {coverBusy ? 'Kapak işleniyor…' : 'Kamera ile çek'}
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="sr-only"
                  onChange={onCoverFile}
                  disabled={coverBusy || disabled}
                />
              </label>
              <label
                className={`inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-frame-line bg-paper px-2 py-1.5 text-[11px] font-semibold text-ink transition-colors hover:border-brass ${coverBusy ? 'pointer-events-none opacity-60' : ''}`}
              >
                <ImagePlus size={13} aria-hidden="true" />
                Galeriden seç
                <input
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={onCoverFile}
                  disabled={coverBusy || disabled}
                />
              </label>
            </div>
          ) : !coverPreview ? (
            <p className="mt-2 text-center text-[11px] leading-snug text-ink-muted">Kapak bulunamadı. Sonra detaydan ekleyebilirsin.</p>
          ) : null}
        </div>

        {/* Alanlar */}
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <label className="block">
            <span className={labelClass}>Kitap adı</span>
            <input
              type="text"
              value={draft.title}
              onChange={(event) => onChange({ title: event.target.value })}
              placeholder="Örn. Tutunamayanlar"
              className={`${fieldClass} font-display font-semibold`}
              disabled={disabled}
            />
          </label>
          <label className="block">
            <span className={labelClass}>Yazar</span>
            <input
              type="text"
              value={draft.author}
              onChange={(event) => onChange({ author: event.target.value })}
              placeholder="Örn. Oğuz Atay"
              className={fieldClass}
              disabled={disabled}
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
                onChange={(event) => onChange({ pages: event.target.value })}
                placeholder="240"
                className={fieldClass}
                disabled={disabled}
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
                onChange={(event) => onChange({ publishedYear: event.target.value })}
                placeholder="1984"
                className={fieldClass}
                disabled={disabled}
              />
            </label>
          </div>
          <label className="block">
            <span className={labelClass}>ISBN</span>
            <input
              type="text"
              inputMode="numeric"
              value={draft.isbn}
              onChange={(event) => onChange({ isbn: event.target.value })}
              placeholder="978..."
              className={fieldClass}
              disabled={disabled}
            />
          </label>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
                onClick={() => onChange({ status })}
                className={`rounded-lg px-2 py-1.5 text-xs font-semibold transition-colors ${
                  draft.status === status ? 'bg-shelf text-paper-bright shadow-sm' : 'text-ink-muted hover:text-ink'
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
            size={20}
            interactive
            onChange={(rating) => onChange({ rating })}
            label="Kitap puanı"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="block">
          <span className={labelClass}>Kitaplık</span>
          <select
            value={draft.bookcaseId}
            onChange={(event) => {
              const nextBookcase = bookcases.find((entry) => entry.id === event.target.value);
              onChange({
                bookcaseId: event.target.value,
                shelfIndex: Math.min(draft.shelfIndex, (nextBookcase?.shelfCount ?? 4) - 1),
              });
            }}
            className={fieldClass}
            disabled={disabled}
          >
            {bookcases.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.name}
              </option>
            ))}
          </select>
        </label>
        <div>
          <span className={labelClass}>Raf</span>
          <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Raf seçimi">
            {Array.from({ length: shelfCount }, (_, shelfIndex) => (
              <button
                key={shelfIndex}
                type="button"
                aria-pressed={draft.shelfIndex === shelfIndex}
                aria-label={`${shelfIndex + 1}. raf`}
                onClick={() => onChange({ shelfIndex })}
                className={`rounded-xl border px-2 py-2 text-xs font-semibold transition-colors ${
                  draft.shelfIndex === shelfIndex
                    ? 'border-transparent bg-shelf text-paper-bright'
                    : 'border-frame-line bg-paper text-ink-muted hover:text-ink'
                }`}
              >
                {shelfIndex + 1}. raf
              </button>
            ))}
          </div>
        </div>
      </div>

      <label className="block">
        <span className={labelClass}>Kısa özet</span>
        <textarea
          rows={3}
          value={draft.summary}
          onChange={(event) => onChange({ summary: event.target.value })}
          placeholder="Kitabı birkaç cümleyle anlat."
          className={`${fieldClass} resize-y leading-relaxed`}
          disabled={disabled}
        />
      </label>
    </div>
  );
}

/* ——— Ana sayfa ——— */

const TABS: ReadonlyArray<{ id: AddTab; label: string }> = [
  { id: 'search', label: 'Ara' },
  { id: 'isbn', label: 'Barkod' },
  { id: 'manual', label: 'Elle Ekle' },
];

export function AddBookSheet({
  open,
  onClose,
  bookcases,
  existingBooks,
  defaultBookcaseId,
  defaultShelfIndex = 0,
  onOpenExistingBook,
}: AddBookSheetProps) {
  const [tab, setTab] = useState<AddTab>('search');

  // Arama sekmesi
  const [searchQuery, setSearchQuery] = useState('');
  const [searchNonce, setSearchNonce] = useState(0);
  const [results, setResults] = useState<OpenLibrarySearchResult[]>([]);
  const [searchState, setSearchState] = useState<'idle' | 'loading' | 'done' | 'error'>('idle');
  const [pickBusyKey, setPickBusyKey] = useState<string | null>(null);
  const [pickError, setPickError] = useState('');

  // Seçilen kitap önizlemesi (arama ve ISBN ortak)
  const [picked, setPicked] = useState<NewBookDraft | null>(null);
  const { cover: pickedCover, replace: replacePickedCover } = usePendingCover();

  // ISBN sekmesi
  const [isbnInput, setIsbnInput] = useState('');
  const [isbnBusy, setIsbnBusy] = useState(false);
  const [isbnError, setIsbnError] = useState('');
  const isbnBusyRef = useRef(false);

  // Kamera
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cameraRunning, setCameraRunning] = useState(false);
  const [cameraAttempt, setCameraAttempt] = useState(0);
  const [cameraStatus, setCameraStatus] = useState<'idle' | 'starting' | 'live' | 'error'>('idle');
  const [cameraMessage, setCameraMessage] = useState('');
  const [torchAvailable, setTorchAvailable] = useState(false);
  const [torchOn, setTorchOn] = useState(false);

  // Elle ekleme sekmesi
  const [manual, setManual] = useState<NewBookDraft>(() => emptyDraft(defaultBookcaseId, defaultShelfIndex));
  const { cover: manualCover, replace: replaceManualCover } = usePendingCover();
  const [manualCoverBusy, setManualCoverBusy] = useState(false);

  // Kaydetme
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [saveDuplicate, setSaveDuplicate] = useState<BookItem | null>(null);

  const isbnTypedDuplicate = findDuplicateBook(existingBooks, {
    title: '',
    author: '',
    isbn: isbnInput,
  });
  const pickedDuplicate = picked
    ? findDuplicateBook(existingBooks, {
        title: picked.title,
        author: picked.author,
        isbn: picked.isbn,
      })
    : null;
  const manualDuplicate = findDuplicateBook(existingBooks, {
    title: manual.title,
    author: manual.author,
    isbn: manual.isbn,
  });

  // Sayfa açılınca formu sıfırla.
  useEffect(() => {
    if (!open) return;
    setTab('search');
    setSearchQuery('');
    setSearchNonce(0);
    setResults([]);
    setSearchState('idle');
    setPickBusyKey(null);
    setPickError('');
    setPicked(null);
    replacePickedCover(null);
    setIsbnInput('');
    setIsbnBusy(false);
    isbnBusyRef.current = false;
    setIsbnError('');
    setCameraRunning(false);
    setCameraStatus('idle');
    setCameraMessage('');
    setTorchAvailable(false);
    setTorchOn(false);
    setManual(emptyDraft(defaultBookcaseId, defaultShelfIndex));
    replaceManualCover(null);
    setManualCoverBusy(false);
    setSaving(false);
    setSaveError('');
    setSaveDuplicate(null);
  }, [open, defaultBookcaseId, defaultShelfIndex, replacePickedCover, replaceManualCover]);

  // Barkod sekmesi açılınca kamerayı başlat.
  useEffect(() => {
    if (open && tab === 'isbn' && !picked) {
      setCameraRunning(true);
      setCameraStatus('starting');
      setCameraMessage('');
    }
    if (tab !== 'isbn') {
      setCameraRunning(false);
    }
  }, [open, tab, picked]);

  // Open Library araması: 450 ms gecikmeli ve iptal edilebilir.
  useEffect(() => {
    if (!open || tab !== 'search' || picked) return;
    const query = searchQuery.trim();
    if (!query) {
      setResults([]);
      setSearchState('idle');
      return;
    }
    setSearchState('loading');
    setPickError('');
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      searchBooks(query, controller.signal)
        .then((found) => {
          if (controller.signal.aborted) return;
          setResults(found);
          setSearchState('done');
        })
        .catch((cause: unknown) => {
          if (cause instanceof Error && cause.name === 'AbortError') return;
          setResults([]);
          setSearchState('error');
        });
    }, 450);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [open, tab, picked, searchQuery, searchNonce]);

  // ISBN sorgusu. Hem elle hem barkoddan çağrılır.
  const runIsbnLookup = useCallback(
    async (raw: string) => {
      if (isbnBusyRef.current) return;
      const normalized = normalizeIsbn(raw);
      if (!isValidIsbn(normalized)) {
        setIsbnError('ISBN 10 veya 13 hane olmalı ve sağlama toplamı tutmalı.');
        return;
      }
      const duplicateByIsbn = findDuplicateBook(existingBooks, {
        title: '',
        author: '',
        isbn: normalized,
      });
      if (duplicateByIsbn) {
        setIsbnError('');
        setSaveError('');
        setSaveDuplicate(null);
        setPicked(null);
        replacePickedCover(null);
        return;
      }
      isbnBusyRef.current = true;
      setIsbnBusy(true);
      setIsbnError('');
      setSaveError('');
      setSaveDuplicate(null);
      replacePickedCover(null);
      try {
        const lookup = await lookupByIsbn(normalized);
        if (!lookup) {
          setIsbnError('Bu ISBN ile Open Library’de kayıt bulunamadı. Bilgileri Elle Ekle sekmesinden girebilirsin.');
          return;
        }
        const duplicateByMeta = findDuplicateBook(existingBooks, {
          title: lookup.title,
          author: lookup.author,
          isbn: lookup.isbn,
        });
        if (duplicateByMeta) {
          setPicked({
            ...emptyDraft(defaultBookcaseId, defaultShelfIndex),
            title: lookup.title,
            author: lookup.author.trim() || 'Bilinmeyen yazar',
            pages: lookup.pages ? String(lookup.pages) : '200',
            publishedYear: lookup.publishedYear ? String(lookup.publishedYear) : '',
            isbn: lookup.isbn,
            summary: lookup.summary,
            heightSeed: lookup.isbn,
          });
          setCameraRunning(false);
          setCameraStatus('idle');
          return;
        }
        const blob = await fetchCoverBlob(lookup.coverCandidates);
        const palette = blob ? await extractSpinePaletteFromBlob(blob) : null;
        replacePickedCover(blob);
        setPicked({
          ...emptyDraft(defaultBookcaseId, defaultShelfIndex),
          title: lookup.title,
          author: lookup.author.trim() || 'Bilinmeyen yazar',
          pages: lookup.pages ? String(lookup.pages) : '200',
          publishedYear: lookup.publishedYear ? String(lookup.publishedYear) : '',
          isbn: lookup.isbn,
          summary: lookup.summary,
          heightSeed: lookup.isbn,
          ...(palette ?? {}),
        });
        setCameraRunning(false);
        setCameraStatus('idle');
      } catch {
        setIsbnError('ISBN sorgusu başarısız oldu. İnternet bağlantını kontrol et.');
      } finally {
        isbnBusyRef.current = false;
        setIsbnBusy(false);
      }
    },
    [defaultBookcaseId, defaultShelfIndex, existingBooks, replacePickedCover],
  );

  const lookupRef = useRef(runIsbnLookup);
  useEffect(() => {
    lookupRef.current = runIsbnLookup;
  }, [runIsbnLookup]);

  // Arka kamera ve barkod taraması. Sekme değişince veya kapanınca kamera kapatılır.
  useEffect(() => {
    if (!open || tab !== 'isbn' || !cameraRunning || picked) return;

    let cancelled = false;
    let scanTimer: number | null = null;
    let activeStream: MediaStream | null = null;

    const stopStream = () => {
      if (scanTimer !== null) {
        window.clearInterval(scanTimer);
        scanTimer = null;
      }
      if (activeStream) {
        for (const track of activeStream.getTracks()) track.stop();
        activeStream = null;
      }
      streamRef.current = null;
      if (videoRef.current) videoRef.current.srcObject = null;
    };

    const start = async () => {
      setCameraStatus('starting');
      setCameraMessage('');
      setTorchAvailable(false);
      setTorchOn(false);

      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setCameraStatus('error');
        setCameraMessage('Kamera bu tarayıcıda kullanılamıyor. ISBN’i elle yazabilirsin.');
        return;
      }
      if (!window.isSecureContext) {
        setCameraStatus('error');
        setCameraMessage('Kamera için güvenli bağlantı (HTTPS) gerekir. ISBN’i elle yazabilirsin.');
        return;
      }

      try {
        activeStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        if (cancelled) {
          stopStream();
          return;
        }
        streamRef.current = activeStream;
        const video = videoRef.current;
        if (video) {
          video.srcObject = activeStream;
          try {
            await video.play();
          } catch {
            // Otomatik oynatma engellenirse kare yine de gelebilir.
          }
        }
        const track = activeStream.getVideoTracks()[0];
        const capabilities = track?.getCapabilities?.() as (MediaTrackCapabilities & { torch?: boolean }) | undefined;
        if (capabilities?.torch) setTorchAvailable(true);
        if (cancelled) {
          stopStream();
          return;
        }
        setCameraStatus('live');

        const detector = await createBarcodeDetector();
        if (cancelled) {
          stopStream();
          return;
        }
        if (!detector) {
          stopStream();
          setCameraRunning(false);
          setCameraStatus('error');
          setCameraMessage('Barkod okuyucu başlatılamadı. ISBN’i elle yazabilirsin.');
          return;
        }

        scanTimer = window.setInterval(() => {
          const currentVideo = videoRef.current;
          if (!currentVideo || currentVideo.readyState < 2 || isbnBusyRef.current) return;
          detector
            .detect(currentVideo)
            .then((codes) => {
              if (cancelled) return;
              for (const code of codes) {
                const normalized = normalizeIsbn(code.rawValue);
                if (!isValidIsbn(normalized)) continue;
                setIsbnInput(normalized);
                setCameraRunning(false);
                void lookupRef.current(normalized);
                break;
              }
            })
            .catch(() => {
              // Bu kare okunamadı. Sonraki denemede tekrar bakılır.
            });
        }, 350);
      } catch (cause) {
        if (cancelled) return;
        stopStream();
        setCameraStatus('error');
        const name = cause instanceof DOMException ? cause.name : '';
        if (name === 'NotAllowedError' || name === 'SecurityError') {
          setCameraMessage('Kamera izni verilmedi. Tarayıcı ayarlarından izin ver veya ISBN’i elle yaz.');
        } else if (name === 'NotFoundError' || name === 'OverconstrainedError') {
          setCameraMessage('Arka kamera bulunamadı. ISBN’i elle yazabilirsin.');
        } else if (name === 'NotReadableError') {
          setCameraMessage('Kamera başka bir uygulama tarafından kullanılıyor. ISBN’i elle yazabilirsin.');
        } else {
          setCameraMessage('Kamera açılamadı. ISBN’i elle yazabilirsin.');
        }
      }
    };

    void start();
    return () => {
      cancelled = true;
      stopStream();
    };
  }, [open, tab, cameraRunning, cameraAttempt, picked]);

  const handlePickSearchResult = async (result: OpenLibrarySearchResult) => {
    if (pickBusyKey) return;
    const duplicate = findDuplicateBook(existingBooks, {
      title: result.title,
      author: result.author,
      isbn: result.isbns[0],
    });
    if (duplicate) {
      onOpenExistingBook(duplicate);
      return;
    }
    setPickBusyKey(result.key);
    setPickError('');
    setSaveError('');
    try {
      const candidates = buildCoverCandidates({ isbn: result.isbns[0], coverId: result.coverId });
      const urls = result.coverUrl ? [result.coverUrl, ...candidates] : candidates;
      const [summary, blob] = await Promise.all([
        fetchWorkSummary(result.key).catch(() => ''),
        urls.length > 0 ? fetchCoverBlob(urls) : Promise.resolve(null),
      ]);
      const palette = blob ? await extractSpinePaletteFromBlob(blob) : null;
      replacePickedCover(blob);
      setPicked({
        ...emptyDraft(defaultBookcaseId, defaultShelfIndex),
        title: result.title,
        author: result.author.trim() || 'Bilinmeyen yazar',
        pages: result.pages ? String(result.pages) : '200',
        publishedYear: result.firstPublishYear ? String(result.firstPublishYear) : '',
        isbn: result.isbns[0] ?? '',
        summary,
        heightSeed: result.key,
        ...(palette ?? {}),
      });
    } catch {
      setPickError('Kitap bilgileri getirilemedi. Tekrar dene.');
    } finally {
      setPickBusyKey(null);
    }
  };

  const handleManualCoverFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || manualCoverBusy) return;
    setManualCoverBusy(true);
    setSaveError('');
    try {
      const compressed = await compressImageToBlob(file);
      const palette = await extractSpinePaletteFromBlob(compressed);
      replaceManualCover(compressed);
      setManual((previous) => ({ ...previous, ...palette }));
    } catch {
      setSaveError('Kapak görseli işlenemedi. Başka bir fotoğraf dene.');
    } finally {
      setManualCoverBusy(false);
    }
  };

  const saveDraft = async (draft: NewBookDraft, cover: PendingCover | null) => {
    if (saving || manualCoverBusy) return;
    setSaveError('');
    const title = draft.title.trim();
    const author = draft.author.trim();
    if (!title) {
      setSaveError('Kitap adı boş olamaz.');
      return;
    }
    if (!author) {
      setSaveError('Yazar adı boş olamaz.');
      return;
    }
    const pages = Number.parseInt(draft.pages, 10);
    if (!Number.isInteger(pages) || pages < 1 || pages > 20_000) {
      setSaveError('Sayfa sayısı 1 ile 20000 arasında olmalı.');
      return;
    }
    let publishedYear: number | undefined;
    if (draft.publishedYear.trim().length > 0) {
      const year = Number.parseInt(draft.publishedYear, 10);
      if (!Number.isInteger(year) || year < 1 || year > 3000) {
        setSaveError('Yayın yılı geçerli bir sayı olmalı.');
        return;
      }
      publishedYear = year;
    }
    const bookcase = bookcases.find((entry) => entry.id === draft.bookcaseId) ?? bookcases[0];
    if (!bookcase) {
      setSaveError('Kayıt için kitaplık bulunamadı.');
      return;
    }
    const shelfIndex = Math.min(Math.max(0, draft.shelfIndex), bookcase.shelfCount - 1);

    const duplicate = findDuplicateBook(existingBooks, {
      title,
      author,
      isbn: draft.isbn.trim() || undefined,
    });
    if (duplicate) {
      setSaveDuplicate(duplicate);
      setSaveError(`Bu kitap zaten ${formatBookLocation(duplicate, bookcases)} konumunda var.`);
      return;
    }

    setSaving(true);
    setSaveDuplicate(null);
    let coverId: string | undefined;
    try {
      if (cover) {
        coverId = `cover-${createLocalId()}`;
        await saveCoverBlob(coverId, cover.blob);
      }
      await addBook({
        bookcaseId: bookcase.id,
        shelfIndex,
        title,
        author,
        isbn: draft.isbn.trim() || undefined,
        pages,
        publishedYear,
        summary: draft.summary.trim(),
        status: draft.status,
        rating: clampRating(draft.rating),
        finishedAt: draft.status === 'read' ? new Date().toISOString() : undefined,
        notes: draft.notes.trim(),
        quotes: [],
        spineColor: draft.spineColor,
        spineAccent: draft.spineAccent,
        spineTextColor: draft.spineTextColor,
        heightPx: calculateBookHeight(`${draft.heightSeed}-${title}-${author}`),
        coverBlobId: coverId,
      });
      onClose();
    } catch (cause) {
      if (coverId) void deleteCoverBlob(coverId).catch(() => undefined);
      if (cause instanceof DuplicateBookError) {
        setSaveDuplicate(cause.existingBook);
        setSaveError(
          `Bu kitap zaten ${formatBookLocation(cause.existingBook, bookcases)} konumunda var.`,
        );
      } else {
        setSaveDuplicate(null);
        setSaveError(cause instanceof Error ? cause.message : 'Kitap rafa eklenemedi.');
      }
    } finally {
      setSaving(false);
    }
  };

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({ advanced: [{ torch: next }] } as unknown as MediaTrackConstraints);
      setTorchOn(next);
    } catch {
      setTorchAvailable(false);
    }
  };

  const openCameraAgain = () => {
    setCameraMessage('');
    setCameraStatus('starting');
    setCameraRunning(true);
    setCameraAttempt((attempt) => attempt + 1);
  };

  const updatePicked = (patch: Partial<NewBookDraft>) => {
    setPicked((previous) => (previous ? { ...previous, ...patch } : previous));
    setSaveError('');
    setSaveDuplicate(null);
  };

  const renderDuplicateBanner = (book: BookItem | null) => {
    if (!book) return null;
    return (
      <div
        role="alert"
        data-duplicate-warning="add"
        className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-wine/40 bg-wine/10 px-3 py-2 text-xs font-medium text-wine"
      >
        <span>Bu kitap zaten {formatBookLocation(book, bookcases)} konumunda var.</span>
        <button
          type="button"
          onClick={() => onOpenExistingBook(book)}
          className="shrink-0 rounded-lg border border-wine/50 bg-paper px-2.5 py-1 text-[11px] font-semibold text-wine transition-colors hover:bg-wine/10"
        >
          Mevcut kitaba git
        </button>
      </div>
    );
  };

  const renderPickedPreview = (backLabel: string, onBack: () => void) => {
    if (!picked) return null;
    const duplicate = pickedDuplicate ?? saveDuplicate;
    return (
      <div>
        <div className="mb-3 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              setSaveError('');
              setSaveDuplicate(null);
              onBack();
            }}
            className={quietButtonClass}
          >
            <ArrowLeft size={14} aria-hidden="true" />
            {backLabel}
          </button>
          <span className="text-xs font-medium text-ink-muted">Bilgileri düzenleyip rafa ekle</span>
        </div>
        {renderDuplicateBanner(duplicate)}
        <div className={duplicate ? 'mt-3' : ''}>
          <BookFields
            draft={picked}
            onChange={updatePicked}
            bookcases={bookcases}
            coverPreview={pickedCover?.url ?? null}
            disabled={saving}
          />
        </div>
        {saveError && !duplicate ? (
          <p role="alert" className="mt-3 rounded-xl border border-wine/40 bg-wine/10 px-3 py-2 text-xs font-medium text-wine">
            {saveError}
          </p>
        ) : null}
        <div className="mt-4 flex items-center justify-end gap-2 border-t border-frame-line/70 pt-4">
          <button type="button" onClick={onBack} disabled={saving} className={ghostButtonClass}>
            Vazgeç
          </button>
          <button
            type="button"
            onClick={() => void saveDraft(picked, pickedCover)}
            disabled={saving || Boolean(duplicate)}
            className={primaryButtonClass}
          >
            {saving ? <LoaderCircle size={15} className="animate-spin" aria-hidden="true" /> : null}
            {saving ? 'Rafa ekleniyor…' : 'Rafa ekle'}
          </button>
        </div>
      </div>
    );
  };

  const renderSearchTab = () => {
    if (picked) {
      return renderPickedPreview('Aramaya dön', () => {
        setPicked(null);
        replacePickedCover(null);
      });
    }

    return (
      <div>
        <label className="relative block">
          <span className="sr-only">Kitap ara</span>
          <Search
            size={16}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="Kitap adı, yazar veya ISBN ara"
            className={`${fieldClass} pl-9`}
            autoComplete="off"
            enterKeyHint="search"
          />
          {searchState === 'loading' ? (
            <LoaderCircle
              size={16}
              className="absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-brass"
              aria-hidden="true"
            />
          ) : null}
        </label>

        {pickError ? (
          <p role="alert" className="mt-3 rounded-xl border border-wine/40 bg-wine/10 px-3 py-2 text-xs font-medium text-wine">
            {pickError}
          </p>
        ) : null}

        {pickBusyKey ? (
          <p role="status" className="mt-3 flex items-center gap-2 text-xs font-medium text-ink-muted">
            <LoaderCircle size={14} className="animate-spin text-brass" aria-hidden="true" />
            Kapak ve özet hazırlanıyor…
          </p>
        ) : null}

        <div className="mt-3">
          {searchState === 'idle' ? (
            <div className="rounded-2xl border border-dashed border-frame-line px-4 py-8 text-center">
              <p className="font-display text-[15px] font-semibold text-ink">Open Library’de ara</p>
              <p className="mx-auto mt-1 max-w-xs text-xs leading-relaxed text-ink-muted">
                Kitap adı, yazar veya ISBN yaz. Kapağı ve özetiyle birlikte rafına ekle.
              </p>
            </div>
          ) : null}

          {searchState === 'error' ? (
            <div className="rounded-2xl border border-frame-line bg-paper px-4 py-5 text-center">
              <p className="text-sm font-medium text-ink">Arama yapılamadı.</p>
              <p className="mt-1 text-xs text-ink-muted">İnternet bağlantını kontrol et ve tekrar dene.</p>
              <button type="button" onClick={() => setSearchNonce((value) => value + 1)} className={`${ghostButtonClass} mt-3`}>
                Tekrar dene
              </button>
            </div>
          ) : null}

          {searchState === 'done' && results.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-frame-line px-4 py-6 text-center text-xs leading-relaxed text-ink-muted">
              Sonuç bulunamadı. Farklı bir kelime dene veya Barkod sekmesinden ISBN ile ara.
            </p>
          ) : null}

          {results.length > 0 && searchState !== 'loading' ? (
            <ul className="flex flex-col gap-2" aria-label="Arama sonuçları">
              {results.map((result) => {
                const thumbUrl = result.coverId
                  ? `https://covers.openlibrary.org/b/id/${result.coverId}-M.jpg`
                  : null;
                const isBusy = pickBusyKey === result.key;
                const duplicate = findDuplicateBook(existingBooks, {
                  title: result.title,
                  author: result.author,
                  isbn: result.isbns[0],
                });
                return (
                  <li key={result.key}>
                    <button
                      type="button"
                      onClick={() => {
                        if (duplicate) onOpenExistingBook(duplicate);
                        else void handlePickSearchResult(result);
                      }}
                      disabled={pickBusyKey !== null}
                      className="flex w-full items-center gap-3 rounded-2xl border border-frame-line bg-paper p-2.5 text-left transition-colors hover:border-brass disabled:cursor-wait disabled:opacity-60"
                    >
                      <span className="relative flex h-[62px] w-[44px] shrink-0 items-center justify-center overflow-hidden rounded-[3px_6px_6px_3px] bg-frame-deep text-ink-muted">
                        <BookOpen size={16} aria-hidden="true" />
                        {thumbUrl ? (
                          <img
                            src={thumbUrl}
                            alt=""
                            loading="lazy"
                            className="absolute inset-0 h-full w-full object-cover"
                            onError={(event) => {
                              event.currentTarget.style.display = 'none';
                            }}
                          />
                        ) : null}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block font-display text-sm font-semibold leading-snug text-ink">
                          {result.title}
                        </span>
                        <span className="mt-0.5 block truncate text-xs text-ink-muted">
                          {result.author || 'Yazar bilinmiyor'}
                        </span>
                        <span className="mt-0.5 block text-[11px] text-ink-muted/90">
                          {result.firstPublishYear ?? 'Yıl yok'}
                          {result.pages ? `, ${result.pages} sayfa` : ''}
                        </span>
                        {duplicate ? (
                          <span
                            data-duplicate-badge="search"
                            className="mt-1 inline-flex rounded-full bg-wine/10 px-2 py-0.5 text-[10px] font-semibold text-wine"
                          >
                            Kitaplığında var · {formatBookLocation(duplicate, bookcases)}
                          </span>
                        ) : null}
                      </span>
                      <span className="flex size-7 shrink-0 items-center justify-center text-ink-muted">
                        {isBusy ? (
                          <LoaderCircle size={16} className="animate-spin text-brass" aria-hidden="true" />
                        ) : (
                          <ChevronRight size={17} aria-hidden="true" />
                        )}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}

          {searchState === 'loading' && results.length > 0 ? (
            <p className="mt-2 flex items-center gap-2 text-xs text-ink-muted" role="status">
              <LoaderCircle size={13} className="animate-spin" aria-hidden="true" />
              Kitaplar aranıyor…
            </p>
          ) : null}
        </div>
      </div>
    );
  };

  const renderIsbnTab = () => {
    if (picked) {
      return renderPickedPreview('Barkoda dön', () => {
        setPicked(null);
        replacePickedCover(null);
        setIsbnError('');
        setCameraStatus('starting');
        setCameraRunning(true);
        setCameraAttempt((attempt) => attempt + 1);
      });
    }

    const showLiveVideo = cameraRunning && cameraStatus !== 'error';

    return (
      <div>
        <div className="relative h-[212px] overflow-hidden rounded-2xl border border-frame-line bg-[#0b0f16]">
          {showLiveVideo ? (
            <>
              <video
                ref={videoRef}
                className="h-full w-full object-cover"
                playsInline
                muted
                autoPlay
                aria-label="Barkod kamera görüntüsü"
              />
              {/* Nişangâh çerçevesi */}
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center" aria-hidden="true">
                <div className="relative h-[112px] w-[76%] max-w-[280px] overflow-hidden rounded-xl">
                  <span className="absolute left-0 top-0 size-6 rounded-tl-lg border-l-[3px] border-t-[3px] border-[#ffc070]" />
                  <span className="absolute right-0 top-0 size-6 rounded-tr-lg border-r-[3px] border-t-[3px] border-[#ffc070]" />
                  <span className="absolute bottom-0 left-0 size-6 rounded-bl-lg border-b-[3px] border-l-[3px] border-[#ffc070]" />
                  <span className="absolute bottom-0 right-0 size-6 rounded-br-lg border-b-[3px] border-r-[3px] border-[#ffc070]" />
                  <span
                    className="scan-sweep absolute inset-x-2 top-2 h-0.5 rounded-full bg-[#ffc070]"
                    style={{ boxShadow: '0 0 10px 2px rgba(255,192,112,0.8)' }}
                  />
                </div>
              </div>
              {cameraStatus === 'starting' ? (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#0b0f16]/80 text-[#f2ebdf]">
                  <LoaderCircle size={22} className="animate-spin text-[#ffc070]" aria-hidden="true" />
                  <p className="text-xs font-medium">Kamera açılıyor…</p>
                </div>
              ) : (
                <p className="pointer-events-none absolute inset-x-0 bottom-2 text-center text-[11px] font-medium text-[#f7f1e5] drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)]">
                  Kitabın arkasındaki barkodu çerçeveye hizala
                </p>
              )}
              <div className="absolute right-2 top-2 flex items-center gap-1.5">
                {torchAvailable ? (
                  <button
                    type="button"
                    onClick={() => void toggleTorch()}
                    aria-pressed={torchOn}
                    aria-label="Flaşı aç veya kapat"
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1.5 text-[11px] font-semibold backdrop-blur-sm transition-colors ${
                      torchOn
                        ? 'border-[#ffc070] bg-[#ffc070]/25 text-[#ffe6bd]'
                        : 'border-white/25 bg-black/45 text-[#f7f1e5] hover:border-white/50'
                    }`}
                  >
                    <Zap size={12} aria-hidden="true" />
                    Flaş
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => setCameraRunning(false)}
                  aria-label="Kamerayı kapat"
                  className="inline-flex items-center gap-1 rounded-full border border-white/25 bg-black/45 px-2.5 py-1.5 text-[11px] font-semibold text-[#f7f1e5] backdrop-blur-sm transition-colors hover:border-white/50"
                >
                  <CameraOff size={12} aria-hidden="true" />
                  Kapat
                </button>
              </div>
            </>
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-2 px-5 text-center">
              {cameraMessage ? (
                <>
                  <ScanBarcode size={26} className="text-brass" aria-hidden="true" />
                  <p role="status" className="max-w-xs text-xs leading-relaxed text-[#e8e0d2]">
                    {cameraMessage}
                  </p>
                  <button
                    type="button"
                    onClick={openCameraAgain}
                    className="mt-1 inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/10 px-3 py-1.5 text-[11px] font-semibold text-[#f7f1e5] transition-colors hover:border-[#ffc070]"
                  >
                    <Camera size={13} aria-hidden="true" />
                    Kamerayı yeniden dene
                  </button>
                </>
              ) : (
                <>
                  <CameraOff size={24} className="text-brass/80" aria-hidden="true" />
                  <p className="text-xs text-[#e8e0d2]">Kamera kapalı.</p>
                  <button
                    type="button"
                    onClick={openCameraAgain}
                    className="mt-1 inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/10 px-3 py-1.5 text-[11px] font-semibold text-[#f7f1e5] transition-colors hover:border-[#ffc070]"
                  >
                    <Camera size={13} aria-hidden="true" />
                    Kamerayı aç
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        {/* ISBN elle girişi her durumda açık */}
        <form
          className="mt-4"
          onSubmit={(event) => {
            event.preventDefault();
            void runIsbnLookup(isbnInput);
          }}
        >
          <label className="block">
            <span className={labelClass}>ISBN ile ara</span>
            <div className="flex items-center gap-2">
              <input
                type="text"
                inputMode="numeric"
                value={isbnInput}
                onChange={(event) => {
                  setIsbnInput(event.target.value);
                  setIsbnError('');
                }}
                placeholder="978..."
                className={fieldClass}
                disabled={isbnBusy}
                autoComplete="off"
              />
              <button
                type="submit"
                disabled={isbnBusy || isbnInput.trim().length === 0}
                className={`${primaryButtonClass} shrink-0 px-3.5`}
              >
                {isbnBusy ? <LoaderCircle size={15} className="animate-spin" aria-hidden="true" /> : null}
                {isbnBusy ? 'Aranıyor…' : 'ISBN ile getir'}
              </button>
            </div>
          </label>
          <p className="mt-1.5 text-[11px] leading-relaxed text-ink-muted">
            ISBN genelde kitabın arkasındaki barkodun altında yazar. Kamera açılmazsa numarayı buraya yaz.
          </p>
          {isbnError ? (
            <p role="alert" className="mt-2 rounded-xl border border-wine/40 bg-wine/10 px-3 py-2 text-xs font-medium leading-relaxed text-wine">
              {isbnError}
            </p>
          ) : null}
        </form>
        {renderDuplicateBanner(isbnTypedDuplicate)}

        {picked ? (
          <div className="mt-4">
            <button type="button" onClick={() => setPicked(null)} className={quietButtonClass}>
              <ArrowLeft size={14} aria-hidden="true" />
              Geri
            </button>
          </div>
        ) : null}
      </div>
    );
  };

  const renderManualTab = () => {
    const duplicate = manualDuplicate ?? saveDuplicate;
    return (
      <div>
        {renderDuplicateBanner(duplicate)}
        <div className={duplicate ? 'mt-3' : ''}>
          <BookFields
            draft={manual}
            onChange={(patch) => {
              setManual((previous) => ({ ...previous, ...patch }));
              setSaveError('');
              setSaveDuplicate(null);
            }}
            bookcases={bookcases}
            coverPreview={manualCover?.url ?? null}
            showCoverPicker
            coverBusy={manualCoverBusy}
            onCoverFile={handleManualCoverFile}
            disabled={saving}
          />
        </div>
        {saveError && !duplicate ? (
          <p role="alert" className="mt-3 rounded-xl border border-wine/40 bg-wine/10 px-3 py-2 text-xs font-medium text-wine">
            {saveError}
          </p>
        ) : null}
        <div className="mt-4 flex items-center justify-end border-t border-frame-line/70 pt-4">
          <button
            type="button"
            onClick={() => void saveDraft(manual, manualCover)}
            disabled={saving || manualCoverBusy || Boolean(duplicate)}
            className={primaryButtonClass}
          >
            {saving ? <LoaderCircle size={15} className="animate-spin" aria-hidden="true" /> : null}
            {saving ? 'Rafa ekleniyor…' : 'Rafa ekle'}
          </button>
        </div>
      </div>
    );
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Kitaba ekle"
      subtitle="Ara, barkodu tara veya bilgileri elle gir."
      size="lg"
    >
      <div
        className="grid grid-cols-3 gap-1 rounded-xl border border-frame-line bg-paper p-1"
        role="tablist"
        aria-label="Kitap ekleme yöntemi"
      >
        {TABS.map((entry) => {
          const active = tab === entry.id;
          return (
            <button
              key={entry.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setTab(entry.id);
                setSaveError('');
                setSaveDuplicate(null);
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-semibold transition-colors sm:text-sm ${
                active ? 'bg-shelf text-paper-bright shadow-sm' : 'text-ink-muted hover:text-ink'
              }`}
            >
              {entry.id === 'search' ? (
                <Search size={14} aria-hidden="true" />
              ) : entry.id === 'isbn' ? (
                <ScanBarcode size={14} aria-hidden="true" />
              ) : (
                <Pencil size={14} aria-hidden="true" />
              )}
              {entry.label}
            </button>
          );
        })}
      </div>

      <div className="mt-4">
        {tab === 'search' ? renderSearchTab() : null}
        {tab === 'isbn' ? renderIsbnTab() : null}
        {tab === 'manual' ? renderManualTab() : null}
      </div>
    </Sheet>
  );
}
