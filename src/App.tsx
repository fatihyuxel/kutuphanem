import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import {
  BarChart3,
  BookOpen,
  CloudRain,
  Download,
  MoonStar,
  Plus,
  Search,
  Settings,
  Sparkles,
  Sun,
  VolumeX,
  X,
} from 'lucide-react';
import {
  addBookcase,
  db,
  seedInitialLibraryIfEmpty,
  updateSettings,
} from './db/database';
import { DEFAULT_SETTINGS } from './db/backup';
import {
  isBookItem,
  type AppSettings,
  type Bookcase,
  type BookItem,
  type ShelfItem,
} from './types/library';
import { RainSoundEngine, isRainAudioSupported } from './utils/rainAudio';
import { usePwaInstall } from './hooks/usePwaInstall';
import {
  SHELF_FILTERS,
  isFilteringActive,
  matchesShelfFilter,
  type ShelfFilter,
} from './utils/bookUi';
import { BookshelfView } from './components/BookshelfView';
import { BookPulloutCard } from './components/BookPulloutCard';
import { BookDetailSheet } from './components/BookDetailSheet';
import { AddBookSheet } from './components/AddBookSheet';
import { DecorPickerSheet } from './components/DecorPickerSheet';
import { StatsSheet } from './components/StatsSheet';
import { SettingsSheet } from './components/SettingsSheet';
import { fieldClass } from './components/formStyles';

const EMPTY_BOOKCASES: Bookcase[] = [];
const EMPTY_ITEMS: ShelfItem[] = [];
const EMPTY_BOOKS: BookItem[] = [];

type OpenSheet = 'add' | 'decor' | 'stats' | 'settings' | null;

const headerButtonClass =
  'relative flex size-8 shrink-0 items-center justify-center rounded-full border border-frame-line bg-paper text-ink transition-colors hover:border-brass hover:bg-paper-bright min-[420px]:size-9 sm:size-10';

export default function App() {
  const [activeBookcaseId, setActiveBookcaseId] = useState<string | null>(null);
  const [activeBookId, setActiveBookId] = useState<string | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<ShelfFilter>('all');
  const [sheet, setSheet] = useState<OpenSheet>(null);
  const [rainPlaying, setRainPlaying] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const { canInstall, isInstalled, promptInstall } = usePwaInstall();

  // İlk açılışta demo kitaplığı yükle.
  useEffect(() => {
    void seedInitialLibraryIfEmpty().catch(() => undefined);
  }, []);

  // Otomatik akşam modu için dakikada bir saati yenile.
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const bookcases = useLiveQuery(async () => {
    const list = await db.bookcases.toArray();
    return list.sort((left, right) => left.order - right.order || left.id.localeCompare(right.id));
  }, [], EMPTY_BOOKCASES);

  const items = useLiveQuery(() => db.items.toArray(), [], EMPTY_ITEMS);
  const allBooks = useLiveQuery(
    async () => (await db.items.where('kind').equals('book').toArray()).filter(isBookItem),
    [],
    EMPTY_BOOKS,
  );
  const settingsRow = useLiveQuery(() => db.settings.get('singleton'), []);
  const settings: AppSettings = settingsRow ? { ...DEFAULT_SETTINGS, ...settingsRow } : DEFAULT_SETTINGS;

  const isEvening = useMemo(() => {
    if (settings.themeMode === 'evening') return true;
    if (settings.themeMode === 'day') return false;
    const hour = now.getHours();
    return hour >= 19 || hour < 7;
  }, [settings.themeMode, now]);

  useEffect(() => {
    document.documentElement.dataset.theme = isEvening ? 'evening' : 'day';
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', isEvening ? '#131821' : '#f4efe6');
  }, [isEvening]);

  const activeBookcaseIndex = useMemo(() => {
    if (bookcases.length === 0) return -1;
    if (activeBookcaseId) {
      const found = bookcases.findIndex((entry) => entry.id === activeBookcaseId);
      if (found >= 0) return found;
    }
    return 0;
  }, [bookcases, activeBookcaseId]);

  const activeBookcase = activeBookcaseIndex >= 0 ? bookcases[activeBookcaseIndex] ?? null : null;

  const totalBookCount = useMemo(() => items.filter(isBookItem).length, [items]);
  const readBookCount = useMemo(
    () => items.filter((item): item is BookItem => isBookItem(item) && item.status === 'read').length,
    [items],
  );

  const filtering = isFilteringActive(query, filter);
  const matchingIds = useMemo(() => {
    if (!filtering) return null;
    const ids = new Set<string>();
    for (const item of items) {
      if (isBookItem(item) && matchesShelfFilter(item, query, filter)) ids.add(item.id);
    }
    return ids;
  }, [items, query, filter, filtering]);

  const activeBook = useMemo(() => {
    if (!activeBookId) return null;
    return items.find((item): item is BookItem => isBookItem(item) && item.id === activeBookId) ?? null;
  }, [items, activeBookId]);

  // Kitap silinirse açık kalan detay durumunu temizle.
  useEffect(() => {
    if (!activeBook && activeBookId !== null) {
      setActiveBookId(null);
      setDetailOpen(false);
    }
  }, [activeBook, activeBookId]);

  // Yağmur motoru: bileşen ömrü boyunca tek örnek, kapanışta tüm kaynaklar serbest kalır.
  const engineRef = useRef<RainSoundEngine | null>(null);
  const volumeRef = useRef(settings.rainVolume);
  volumeRef.current = settings.rainVolume;

  useEffect(() => {
    const engine = new RainSoundEngine(volumeRef.current);
    engineRef.current = engine;
    return () => {
      engine.dispose();
      if (engineRef.current === engine) engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    engineRef.current?.setVolume(settings.rainVolume);
  }, [settings.rainVolume]);

  const handleToggleRain = useCallback(() => {
    const engine = engineRef.current;
    if (!engine || !isRainAudioSupported()) return;
    if (engine.isPlaying()) {
      engine.stop();
      setRainPlaying(false);
    } else {
      setRainPlaying(true);
      void engine.start().catch(() => setRainPlaying(false));
    }
  }, []);

  const handleRainVolume = useCallback((value: number) => {
    const clamped = Math.min(1, Math.max(0, value));
    engineRef.current?.setVolume(clamped);
    void updateSettings({ rainVolume: clamped }).catch(() => undefined);
  }, []);

  const handleToggleLit = useCallback((itemId: string, nextLit: boolean) => {
    const patch = { lit: nextLit } as unknown as Partial<ShelfItem>;
    void db.items.update(itemId, patch).catch(() => undefined);
  }, []);

  const handleLampToggle = () => {
    void updateSettings({ themeMode: isEvening ? 'day' : 'evening' }).catch(() => undefined);
  };

  const handleSwitchBookcase = useCallback(
    (index: number) => {
      const target = bookcases[index];
      if (!target) return;
      setActiveBookcaseId(target.id);
      setActiveBookId(null);
      setDetailOpen(false);
    },
    [bookcases],
  );

  const handleAddBookcase = useCallback(async (name: string) => {
    const created = await addBookcase(name);
    setActiveBookcaseId(created.id);
    setActiveBookId(null);
    setDetailOpen(false);
  }, []);

  const handleSelectBook = useCallback((book: BookItem) => {
    setActiveBookId(book.id);
  }, []);

  const handleClosePullout = useCallback(() => {
    setActiveBookId(null);
    setDetailOpen(false);
  }, []);

  const handleOpenDetail = useCallback(() => {
    setDetailOpen(true);
  }, []);

  const handleCloseDetail = useCallback(() => {
    setDetailOpen(false);
  }, []);

  const handleBookDeleted = useCallback(() => {
    setActiveBookId(null);
    setDetailOpen(false);
  }, []);

  const handleOpenExistingBook = useCallback((existing: BookItem) => {
    setActiveBookcaseId(existing.bookcaseId);
    setActiveBookId(existing.id);
    setDetailOpen(false);
    setSheet(null);
  }, []);

  const closeSheet = useCallback(() => setSheet(null), []);

  const hasActiveFilterChip = filtering && !searchOpen;

  return (
    <MotionConfig reducedMotion="user">
    <div className="relative mx-auto flex min-h-dvh w-full max-w-[1280px] flex-col lg:py-7">
      <div className="app-shell flex min-h-0 flex-1 flex-col lg:px-6 lg:pb-9 lg:pt-3">
        <main className="mx-auto flex w-full max-w-[1120px] flex-1 flex-col px-3 pb-28 pt-safe sm:px-6 sm:pb-32 lg:px-0">
          {/* Üst çubuk */}
          <header className="flex items-center justify-between gap-2 py-3 sm:py-5">
            <div className="min-w-0">
              <h1 className="title-shadow truncate font-display text-[19px] font-semibold leading-none tracking-tight text-ink min-[380px]:text-[20px] min-[420px]:text-[23px] sm:text-[34px]">
                Kütüphanem
              </h1>
              <p className="mt-1.5 hidden text-xs text-ink-muted sm:block">
                {totalBookCount} kitap, {readBookCount} tanesi okundu.
              </p>
            </div>

            <nav
              className="header-tools flex shrink-0 items-center gap-1 sm:gap-1.5"
              aria-label="Kitaplık araçları"
              data-installable={canInstall ? 'true' : undefined}
            >
              {canInstall ? (
                <button
                  type="button"
                  onClick={() => void promptInstall()}
                  aria-label="Uygulamayı telefona kur"
                  title="Uygulamayı telefona kur"
                  className="install-button flex size-8 shrink-0 items-center justify-center gap-1 rounded-full bg-brass text-[11px] font-bold text-[#1c1917] shadow-[0_8px_18px_-8px_rgba(0,0,0,0.65)] transition-colors hover:bg-brass-soft min-[420px]:h-9 min-[420px]:w-auto min-[420px]:px-2.5 sm:h-10 sm:px-3 sm:text-xs"
                >
                  <Download size={14} aria-hidden="true" />
                  <span className="hidden min-[420px]:inline">Kur</span>
                </button>
              ) : null}

              <button
                type="button"
                onClick={() => setSearchOpen((open) => !open)}
                aria-label={searchOpen ? 'Aramayı kapat' : 'Ara ve filtrele'}
                aria-expanded={searchOpen}
                aria-controls="library-search-panel"
                title="Ara ve filtrele"
                className={`${headerButtonClass} ${searchOpen ? 'border-brass bg-amber-soft/60' : ''}`}
              >
                <Search size={17} aria-hidden="true" />
                {hasActiveFilterChip ? (
                  <span
                    className="absolute right-0.5 top-0.5 size-2 rounded-full bg-[#ffb45e] shadow-[0_0_6px_2px_rgba(255,180,94,0.7)]"
                    aria-hidden="true"
                  />
                ) : null}
              </button>

              <button
                type="button"
                onClick={handleLampToggle}
                aria-label={isEvening ? 'Gündüz ışığına geç' : 'Akşam ışığını aç'}
                aria-pressed={isEvening}
                title={isEvening ? 'Gündüz ışığına geç' : 'Akşam ışığını aç'}
                className={`${headerButtonClass} ${isEvening ? 'border-brass/60 bg-amber-soft/55 text-brass' : ''}`}
              >
                {isEvening ? <Sun size={17} aria-hidden="true" /> : <MoonStar size={17} aria-hidden="true" />}
              </button>

              <button
                type="button"
                onClick={() => setSheet('stats')}
                aria-label="Okuma istatistikleri"
                title="Okuma istatistikleri"
                className={headerButtonClass}
              >
                <BarChart3 size={17} aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() => setSheet('decor')}
                aria-label="Rafları süsle"
                title="Rafları süsle"
                className={headerButtonClass}
              >
                <Sparkles size={17} aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() => setSheet('add')}
                aria-label="Kitap ekle"
                title="Kitap ekle"
                className="flex size-8 shrink-0 items-center justify-center rounded-full border border-transparent bg-shelf text-brass-soft shadow-[0_8px_18px_-8px_rgba(0,0,0,0.65)] transition-colors hover:bg-shelf-bevel min-[420px]:size-9 sm:size-10"
              >
                <Plus size={18} aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() => setSheet('settings')}
                aria-label="Ayarlar"
                title="Ayarlar"
                className={headerButtonClass}
              >
                <Settings size={17} aria-hidden="true" />
              </button>
            </nav>
          </header>

          {/* Açılır arama ve filtre çubuğu */}
          <AnimatePresence initial={false}>
            {searchOpen ? (
              <motion.div
                key="search-panel"
                id="library-search-panel"
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.22, ease: 'easeOut' }}
                className="overflow-hidden"
              >
                <div className="mb-3 rounded-2xl border border-frame-line bg-paper p-2.5 shadow-[0_12px_26px_-20px_var(--c-shadow)] sm:mb-4 sm:p-3">
                  <div className="relative">
                    <Search
                      size={16}
                      className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted"
                      aria-hidden="true"
                    />
                    <input
                      type="search"
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                      placeholder="Kitapta veya yazarda ara"
                      aria-label="Kitaplıkta ara"
                      className={`${fieldClass} pl-9 pr-9`}
                      autoComplete="off"
                    />
                    {query ? (
                      <button
                        type="button"
                        onClick={() => setQuery('')}
                        aria-label="Aramayı temizle"
                        className="absolute right-2 top-1/2 flex size-7 -translate-y-1/2 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-frame-deep hover:text-ink"
                      >
                        <X size={14} aria-hidden="true" />
                      </button>
                    ) : null}
                  </div>

                  <div
                    className="mt-2.5 flex items-center gap-1.5 overflow-x-auto pb-0.5"
                    role="group"
                    aria-label="Okuma durumuna göre filtrele"
                  >
                    {SHELF_FILTERS.map((entry) => {
                      const active = filter === entry.value;
                      return (
                        <button
                          key={entry.value}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setFilter(entry.value)}
                          className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                            active
                              ? 'border-brass bg-amber-soft text-ink shadow-[0_0_14px_-3px_rgba(255,180,94,0.75)]'
                              : 'border-frame-line bg-paper-bright text-ink-muted hover:border-brass/60 hover:text-ink'
                          }`}
                        >
                          {entry.label}
                        </button>
                      );
                    })}
                    {filtering ? (
                      <button
                        type="button"
                        onClick={() => {
                          setQuery('');
                          setFilter('all');
                        }}
                        className="ml-auto shrink-0 rounded-full px-2.5 py-1.5 text-xs font-semibold text-ink-muted transition-colors hover:text-ink"
                      >
                        Temizle
                      </button>
                    ) : null}
                  </div>
                </div>
              </motion.div>
            ) : null}
          </AnimatePresence>

          {/* Kitaplık sahnesi */}
          {activeBookcase ? (
            <BookshelfView
              bookcase={activeBookcase}
              bookcases={bookcases}
              activeBookcaseIndex={activeBookcaseIndex}
              items={items}
              evening={isEvening}
              activeBookId={activeBookId}
              dimmedIds={matchingIds}
              rainPlaying={rainPlaying}
              onToggleRain={handleToggleRain}
              onToggleLit={handleToggleLit}
              onSelectBook={handleSelectBook}
              onSwitchBookcase={handleSwitchBookcase}
              onAddBookcase={handleAddBookcase}
            />
          ) : (
            <div className="parchment-frame noise-overlay relative rounded-[26px] px-6 py-16 text-center">
              <BookOpen size={28} className="mx-auto text-brass" aria-hidden="true" />
              <p className="mt-3 font-display text-lg font-semibold text-ink">Kitaplığın hazırlanıyor…</p>
              <p className="mt-1 text-xs text-ink-muted">Rafların birazdan burada olacak.</p>
            </div>
          )}
        </main>
      </div>

      {/* Raftan çekilen kitap kartı */}
      <BookPulloutCard book={activeBook} onClose={handleClosePullout} onOpenDetail={handleOpenDetail} />

      {/* Sayfalar */}
      <BookDetailSheet
        book={detailOpen ? activeBook : null}
        bookcases={bookcases}
        existingBooks={allBooks}
        onClose={handleCloseDetail}
        onDeleted={handleBookDeleted}
      />
      <AddBookSheet
        open={sheet === 'add'}
        onClose={closeSheet}
        bookcases={bookcases}
        existingBooks={allBooks}
        defaultBookcaseId={activeBookcase?.id ?? 'bc-1'}
        defaultShelfIndex={0}
        onOpenExistingBook={handleOpenExistingBook}
      />
      <DecorPickerSheet
        open={sheet === 'decor'}
        onClose={closeSheet}
        bookcases={bookcases}
        activeBookcaseId={activeBookcase?.id ?? ''}
        items={items}
        evening={isEvening}
      />
      <StatsSheet
        open={sheet === 'stats'}
        onClose={closeSheet}
        items={items}
        yearlyGoal={settings.yearlyGoal}
      />
      <SettingsSheet
        open={sheet === 'settings'}
        onClose={closeSheet}
        settings={settings}
        rainPlaying={rainPlaying}
        onToggleRain={handleToggleRain}
        canInstall={canInstall}
        isInstalled={isInstalled}
        onInstall={promptInstall}
      />

      {/* Alt yüzen yağmur çubuğu */}
      <AnimatePresence>
        {rainPlaying ? (
          <div
            key="rain-bar-wrap"
            className="pointer-events-none fixed inset-x-0 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-30 flex justify-center px-3"
          >
            <motion.div
              initial={{ opacity: 0, y: 22 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 16 }}
              transition={{ type: 'spring', stiffness: 380, damping: 32 }}
              className="pointer-events-auto flex w-full max-w-[420px] items-center gap-2.5 rounded-full border border-frame-line bg-paper-bright/95 px-3.5 py-2 text-ink shadow-[0_18px_40px_-18px_rgba(0,0,0,0.55)] backdrop-blur"
              role="status"
              aria-live="polite"
            >
              <CloudRain size={16} className="shrink-0 text-brass" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate text-xs font-semibold">Yağmur sesi açık</span>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={Math.round(settings.rainVolume * 100)}
                onChange={(event) => handleRainVolume(Number(event.target.value) / 100)}
                aria-label="Yağmur sesi yüksekliği"
                className="h-1.5 w-20 shrink-0 cursor-pointer accent-[#c69246] sm:w-28"
              />
              <button
                type="button"
                onClick={handleToggleRain}
                aria-label="Yağmur sesini kapat"
                title="Yağmur sesini kapat"
                className="flex size-8 shrink-0 items-center justify-center rounded-full border border-frame-line bg-paper text-ink-muted transition-colors hover:border-brass hover:text-ink"
              >
                <VolumeX size={15} aria-hidden="true" />
              </button>
            </motion.div>
          </div>
        ) : null}
      </AnimatePresence>
    </div>
    </MotionConfig>
  );
}
