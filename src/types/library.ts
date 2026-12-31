export const BOOK_STATUSES = ['read', 'reading', 'want'] as const;
export type BookStatus = (typeof BOOK_STATUSES)[number];

export const DECOR_TYPES = [
  'cat-stack',
  'turkish-tea',
  'turntable',
  'candle',
  'tulip-pot',
  'terrarium',
  'hourglass',
  'lantern-hanging',
  'lantern-floor',
  'typewriter',
  'daisy-vase',
] as const;
export type DecorType = (typeof DECOR_TYPES)[number];

export const THEME_MODES = ['auto', 'day', 'evening'] as const;
export type ThemeMode = (typeof THEME_MODES)[number];

export const MAX_SHELVES_PER_BOOKCASE = 4;

export interface Bookcase {
  id: string;
  name: string;
  order: number;
  shelfCount: number;
}

export interface BookItem {
  kind: 'book';
  id: string;
  bookcaseId: string;
  /** Raf sırası. 0 en üst raf, 3 en alt raftır. */
  shelfIndex: number;
  order: number;
  /** Raf içinde soldaki öğeyle aradaki isteğe bağlı boşluk. */
  gapBefore?: number;
  title: string;
  author: string;
  isbn?: string;
  pages: number;
  publishedYear?: number;
  summary: string;
  status: BookStatus;
  /** 0 ile 5 arasında yarım yıldız içerebilen puan. */
  rating: number;
  /** ISO 8601 tarih metni. */
  finishedAt?: string;
  notes: string;
  quotes: string[];
  spineColor: string;
  spineAccent: string;
  spineTextColor: string;
  heightPx: number;
  coverBlobId?: string;
  coverUrl?: string;
  isDemo?: boolean;
  createdAt: string;
}

export interface DecorItem {
  kind: 'decor';
  id: string;
  bookcaseId: string;
  /** Raf sırası. 0 en üst raf, 3 en alt raftır. */
  shelfIndex: number;
  order: number;
  /** Raf içinde soldaki öğeyle aradaki isteğe bağlı boşluk. */
  gapBefore?: number;
  decorType: DecorType;
  lit?: boolean;
}

export type ShelfItem = BookItem | DecorItem;

export interface CoverAsset {
  id: string;
  blob: Blob;
  mimeType: string;
  updatedAt: number;
}

export interface AppSettings {
  id: 'singleton';
  themeMode: ThemeMode;
  /** Yağmur sesi seviyesi. 0 ile 1 arasındadır. */
  rainVolume: number;
  yearlyGoal: number;
  seeded: boolean;
}

export interface BackupCover {
  id: string;
  mimeType: string;
  updatedAt: number;
  /** base64 kodlu data URL. Örnek: data:image/webp;base64,... */
  dataUrl: string;
}

export interface BackupPayload {
  version: 1;
  exportedAt: string;
  bookcases: Bookcase[];
  items: ShelfItem[];
  settings: AppSettings;
  covers: BackupCover[];
}

export function isBookItem(item: ShelfItem): item is BookItem {
  return item.kind === 'book';
}

export function isDecorItem(item: ShelfItem): item is DecorItem {
  return item.kind === 'decor';
}
