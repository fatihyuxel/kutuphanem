// Ayarlar sayfası: tema, yağmur sesi, yıllık hedef, kapak indirme, yedekleme ve demo temizliği.
import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Check, CloudRain, Download, LoaderCircle, Minus, Plus, Trash2, Upload, Volume2 } from 'lucide-react';
import { isBookItem, type AppSettings, type BookItem, type ThemeMode } from '../types/library';
import {
  clearDemoBooks,
  db,
  exportLibraryBackupJson,
  getCoverBlob,
  importLibraryBackup,
  saveCoverBlob,
  updateBook,
  updateSettings,
} from '../db/database';
import { buildCoverCandidates, fetchCoverBlob, lookupByIsbn } from '../services/openLibrary';
import { isValidIsbn } from '../utils/bookGeometry';
import { extractSpinePaletteFromBlob } from '../utils/coverUtils';
import { Sheet } from './Sheet';
import {
  dangerButtonClass,
  dangerSolidButtonClass,
  fieldClass,
  ghostButtonClass,
  primaryButtonClass,
  quietButtonClass,
  sectionTitleClass,
  statusMessageClass,
} from './formStyles';

interface SettingsSheetProps {
  open: boolean;
  onClose: () => void;
  settings: AppSettings;
  rainPlaying: boolean;
  onToggleRain: () => void;
  canInstall: boolean;
  isInstalled: boolean;
  onInstall: () => Promise<boolean>;
}

const THEME_OPTIONS: ReadonlyArray<{ value: ThemeMode; label: string; description: string }> = [
  { value: 'auto', label: 'Otomatik', description: '19:00 sonrası akşam ışığına geçer, 07:00’de gündüze döner.' },
  { value: 'day', label: 'Gündüz', description: 'Doğal pencere ışığı. Peri ışıkları ve mumlar sakin kalır.' },
  { value: 'evening', label: 'Akşam', description: 'Sıcak lamba ışığı, yanan mumlar ve derin raf gölgeleri.' },
];

export function SettingsSheet({
  open,
  onClose,
  settings,
  rainPlaying,
  onToggleRain,
  canInstall,
  isInstalled,
  onInstall,
}: SettingsSheetProps) {
  const [goalInput, setGoalInput] = useState(String(settings.yearlyGoal));
  const [coverRunning, setCoverRunning] = useState(false);
  const [coverProgress, setCoverProgress] = useState<{ done: number; total: number } | null>(null);
  const [coverStatus, setCoverStatus] = useState('');
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupStatus, setBackupStatus] = useState('');
  const [confirmClearDemo, setConfirmClearDemo] = useState(false);
  const [demoBusy, setDemoBusy] = useState(false);
  const [demoStatus, setDemoStatus] = useState('');
  const restoreInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setGoalInput(String(settings.yearlyGoal));
  }, [settings.yearlyGoal]);

  const handleTheme = (themeMode: ThemeMode) => {
    void updateSettings({ themeMode });
  };

  const handleRainVolume = (value: number) => {
    void updateSettings({ rainVolume: Math.min(1, Math.max(0, value / 100)) });
  };

  const commitGoal = (raw: string) => {
    const parsed = Number.parseInt(raw, 10);
    if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 10_000) {
      if (parsed !== settings.yearlyGoal) void updateSettings({ yearlyGoal: parsed });
    } else {
      setGoalInput(String(settings.yearlyGoal));
    }
  };

  const stepGoal = (delta: number) => {
    const next = Math.min(10_000, Math.max(1, settings.yearlyGoal + delta));
    setGoalInput(String(next));
    void updateSettings({ yearlyGoal: next });
  };

  const handleDownloadCovers = async () => {
    if (coverRunning) return;
    setCoverRunning(true);
    setCoverStatus('');
    setCoverProgress(null);
    try {
      const allItems = await db.items.toArray();
      const demoBooks = allItems.filter(isBookItem).filter((book) => book.isDemo === true);
      const targets: BookItem[] = [];
      for (const book of demoBooks) {
        if (book.coverBlobId) {
          const existing = await getCoverBlob(book.coverBlobId);
          if (existing) continue;
        }
        targets.push(book);
      }

      if (targets.length === 0) {
        setCoverStatus(
          demoBooks.length === 0
            ? 'Örnek kitap bulunmuyor.'
            : 'Tüm örnek kitapların kapağı zaten indirilmiş.',
        );
        return;
      }

      setCoverProgress({ done: 0, total: targets.length });
      let downloaded = 0;

      for (let index = 0; index < targets.length; index += 1) {
        const book = targets[index]!;
        try {
          const isbn = book.isbn?.trim();
          let blob: Blob | null = null;
          if (isbn && isValidIsbn(isbn)) {
            blob = await fetchCoverBlob(buildCoverCandidates({ isbn }));
            if (!blob) {
              const lookup = await lookupByIsbn(isbn);
              if (lookup) blob = await fetchCoverBlob(lookup.coverCandidates);
            }
          }
          if (blob) {
            const coverId = book.coverBlobId ?? `cover-${book.id}`;
            await saveCoverBlob(coverId, blob);
            const palette = await extractSpinePaletteFromBlob(blob);
            await updateBook(book.id, { coverBlobId: coverId, ...palette });
            downloaded += 1;
          }
        } catch {
          // Bu kitabın kapağı indirilemedi. Sıradaki kitaba geç.
        }
        setCoverProgress({ done: index + 1, total: targets.length });
      }

      if (downloaded > 0) {
        const missing = targets.length - downloaded;
        setCoverStatus(
          missing > 0
            ? `${downloaded} kapak indirildi, ${missing} kitapta kapak bulunamadı.`
            : `${downloaded} kapak indirildi.`,
        );
      } else {
        setCoverStatus('Open Library’de bu kitaplar için kapak bulunamadı.');
      }
    } catch {
      setCoverStatus('Kapaklar indirilirken bir sorun oluştu. Tekrar dene.');
    } finally {
      setCoverRunning(false);
    }
  };

  const handleDownloadBackup = async () => {
    if (backupBusy) return;
    setBackupBusy(true);
    setBackupStatus('');
    try {
      const json = await exportLibraryBackupJson();
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const stamp = new Date().toISOString().slice(0, 10);
      link.href = url;
      link.download = `kutuphanem-yedek-${stamp}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      setBackupStatus('Yedek dosyası indirildi.');
    } catch {
      setBackupStatus('Yedek indirilemedi. Tekrar dene.');
    } finally {
      setBackupBusy(false);
    }
  };

  const handleRestoreFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || backupBusy) return;
    setBackupBusy(true);
    setBackupStatus('');
    try {
      const text = await file.text();
      const payload = await importLibraryBackup(text);
      const bookCount = payload.items.filter(isBookItem).length;
      setBackupStatus(`Yedek geri yüklendi: ${bookCount} kitap, ${payload.bookcases.length} kitaplık.`);
    } catch (cause) {
      setBackupStatus(cause instanceof Error ? cause.message : 'Yedek dosyası okunamadı.');
    } finally {
      setBackupBusy(false);
    }
  };

  const handleClearDemo = async () => {
    if (demoBusy) return;
    setDemoBusy(true);
    setDemoStatus('');
    try {
      const count = await clearDemoBooks();
      setDemoStatus(count > 0 ? `${count} örnek kitap kaldırıldı.` : 'Silinecek örnek kitap yok.');
      setConfirmClearDemo(false);
    } catch {
      setDemoStatus('Örnek kitaplar temizlenemedi. Tekrar dene.');
    } finally {
      setDemoBusy(false);
    }
  };

  const rainPercent = Math.round(settings.rainVolume * 100);

  return (
    <Sheet open={open} onClose={onClose} title="Ayarlar" subtitle="Işık, ses ve kitaplık düzeni" size="md">
      <div className="flex flex-col divide-y divide-frame-line/70">
        {/* Tema */}
        <section className="pb-4">
          <h3 className={sectionTitleClass}>Işık</h3>
          <div className="mt-2.5 flex flex-col gap-1.5" role="group" aria-label="Tema seçimi">
            {THEME_OPTIONS.map((option) => {
              const active = settings.themeMode === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleTheme(option.value)}
                  className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors ${
                    active
                      ? 'border-brass bg-amber-soft/45'
                      : 'border-frame-line bg-paper hover:border-brass/70'
                  }`}
                >
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-ink">{option.label}</span>
                    <span className="mt-0.5 block text-[11px] leading-snug text-ink-muted">{option.description}</span>
                  </span>
                  <span
                    className={`flex size-6 shrink-0 items-center justify-center rounded-full border ${
                      active ? 'border-brass bg-brass text-[#1c1917]' : 'border-frame-line text-transparent'
                    }`}
                    aria-hidden="true"
                  >
                    <Check size={14} strokeWidth={3} />
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Yağmur sesi */}
        <section className="py-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className={sectionTitleClass}>Yağmur sesi</h3>
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold tabular-nums text-ink-muted">
              <CloudRain size={14} className="text-brass" aria-hidden="true" />
              %{rainPercent}
            </span>
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-ink-muted">
            Pikaba dokunarak ya da buradan açıp kapatabilirsin. Ses cihazda üretilir, dosya indirmez.
          </p>
          <div className="mt-2.5 flex items-center gap-3">
            <Volume2 size={16} className="shrink-0 text-ink-muted" aria-hidden="true" />
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={rainPercent}
              onChange={(event) => handleRainVolume(Number(event.target.value))}
              aria-label="Yağmur sesi yüksekliği"
              className="h-2 w-full min-w-0 flex-1 cursor-pointer accent-[#c69246]"
            />
          </div>
          <button
            type="button"
            onClick={onToggleRain}
            aria-pressed={rainPlaying}
            className={`${ghostButtonClass} mt-3 w-full sm:w-auto`}
          >
            <CloudRain size={15} aria-hidden="true" />
            {rainPlaying ? 'Yağmuru durdur' : 'Yağmur sesini dene'}
          </button>
        </section>

        {/* Yıllık hedef */}
        <section className="py-4">
          <h3 className={sectionTitleClass}>Yıllık okuma hedefi</h3>
          <div className="mt-2.5 flex items-center gap-2">
            <button
              type="button"
              onClick={() => stepGoal(-1)}
              aria-label="Hedefi bir azalt"
              className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-frame-line bg-paper text-ink transition-colors hover:border-brass"
            >
              <Minus size={16} aria-hidden="true" />
            </button>
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={10000}
              value={goalInput}
              onChange={(event) => setGoalInput(event.target.value)}
              onBlur={(event) => commitGoal(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  commitGoal(goalInput);
                  event.currentTarget.blur();
                }
              }}
              aria-label="Yıllık kitap hedefi"
              className={`${fieldClass} w-[96px] text-center font-semibold`}
            />
            <button
              type="button"
              onClick={() => stepGoal(1)}
              aria-label="Hedefi bir artır"
              className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-frame-line bg-paper text-ink transition-colors hover:border-brass"
            >
              <Plus size={16} aria-hidden="true" />
            </button>
            <span className="ml-1 text-xs text-ink-muted">kitap</span>
          </div>
        </section>

        {/* Örnek kapaklar */}
        <section className="py-4">
          <h3 className={sectionTitleClass}>Örnek kitap kapakları</h3>
          <p className="mt-1 text-[11px] leading-relaxed text-ink-muted">
            Demo kitapların gerçek kapaklarını Open Library’den indirir ve sırt renklerini kapağa göre yeniler.
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleDownloadCovers()}
              disabled={coverRunning}
              className={primaryButtonClass}
            >
              {coverRunning ? (
                <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />
              ) : (
                <Download size={15} aria-hidden="true" />
              )}
              {coverRunning ? 'Kapaklar indiriliyor…' : 'Örnek kitap kapaklarını indir'}
            </button>
            {coverProgress ? (
              <span className="text-xs font-semibold tabular-nums text-ink-muted" role="status">
                {coverProgress.done} / {coverProgress.total} indirildi
              </span>
            ) : null}
          </div>
          {coverProgress && coverRunning ? (
            <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-frame-deep">
              <div
                className="h-full rounded-full transition-[width] duration-300"
                style={{
                  width: `${Math.round((coverProgress.done / Math.max(1, coverProgress.total)) * 100)}%`,
                  background: 'linear-gradient(90deg, #b7813c 0%, #ffc070 100%)',
                }}
              />
            </div>
          ) : null}
          {coverStatus ? (
            <p aria-live="polite" className={`${statusMessageClass} mt-2.5`}>
              {coverStatus}
            </p>
          ) : null}
        </section>

        {/* Telefona kur */}
        <section className="py-4">
          <h3 className={sectionTitleClass}>Uygulamayı telefona kur</h3>
          <p className="mt-1 text-[11px] leading-relaxed text-ink-muted">
            Ana ekrana ekle, çevrimdışı aç ve tam ekran kullan. Veriler yine yalnız cihazında kalır.
          </p>
          <div className="mt-2.5">
            {isInstalled ? (
              <span
                role="status"
                className="inline-flex items-center gap-1.5 rounded-full border border-[#2f5d46]/45 bg-[#2f5d46]/12 px-3 py-1.5 text-xs font-semibold text-ink"
              >
                <Check size={14} className="text-[#2f5d46]" aria-hidden="true" />
                Bu cihazda kurulu
              </span>
            ) : canInstall ? (
              <button
                type="button"
                onClick={() => void onInstall()}
                className={primaryButtonClass}
              >
                <Download size={15} aria-hidden="true" />
                Uygulamayı kur
              </button>
            ) : (
              <p className="text-[11px] leading-relaxed text-ink-muted">
                Android Chrome’da menüden “Uygulamayı yükle” seçeneğini kullan. iPhone’da Safari’de
                Paylaş’a dokunup “Ana Ekrana Ekle” seçeneğini seç.
              </p>
            )}
          </div>
        </section>

        {/* Yedekleme */}
        <section className="py-4">
          <h3 className={sectionTitleClass}>Yedekleme</h3>
          <p className="mt-1 text-[11px] leading-relaxed text-ink-muted">
            Kitapların, rafların, notların ve kapakların tek JSON dosyasında saklanır.
          </p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handleDownloadBackup()}
              disabled={backupBusy}
              className={ghostButtonClass}
            >
              {backupBusy ? (
                <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />
              ) : (
                <Download size={15} aria-hidden="true" />
              )}
              Yedeği indir (JSON)
            </button>
            <button
              type="button"
              onClick={() => restoreInputRef.current?.click()}
              disabled={backupBusy}
              className={ghostButtonClass}
            >
              <Upload size={15} aria-hidden="true" />
              Yedekten geri yükle
            </button>
            <input
              ref={restoreInputRef}
              type="file"
              accept=".json,application/json"
              className="sr-only"
              onChange={handleRestoreFile}
              aria-label="Yedek dosyası seç"
            />
          </div>
          {backupStatus ? (
            <p aria-live="polite" className={`${statusMessageClass} mt-2.5`}>
              {backupStatus}
            </p>
          ) : null}
        </section>

        {/* Örnek kitapları temizle */}
        <section className="pt-4">
          <h3 className={sectionTitleClass}>Örnek kitapları temizle</h3>
          <p className="mt-1 text-[11px] leading-relaxed text-ink-muted">
            Yalnızca başlangıçta yüklenen demo kitaplar silinir. Kendi eklediğin kitaplar ve süsler korunur.
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            {confirmClearDemo ? (
              <>
                <button
                  type="button"
                  onClick={() => void handleClearDemo()}
                  disabled={demoBusy}
                  className={dangerSolidButtonClass}
                >
                  {demoBusy ? 'Temizleniyor…' : 'Emin misin? Örnekleri sil'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearDemo(false)}
                  disabled={demoBusy}
                  className={quietButtonClass}
                >
                  Vazgeç
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClearDemo(true)}
                className={dangerButtonClass}
              >
                <Trash2 size={15} aria-hidden="true" />
                Örnek kitapları temizle
              </button>
            )}
          </div>
          {demoStatus ? (
            <p aria-live="polite" className={`${statusMessageClass} mt-2.5`}>
              {demoStatus}
            </p>
          ) : null}
        </section>
      </div>
    </Sheet>
  );
}
