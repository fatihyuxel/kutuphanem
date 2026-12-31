// Yedekleme verisi için DOM gerektirmeyen saf yardımcılar ve doğrulayıcılar.
import {
  BOOK_STATUSES,
  DECOR_TYPES,
  MAX_SHELVES_PER_BOOKCASE,
  THEME_MODES,
  type AppSettings,
  type BackupCover,
  type BackupPayload,
  type Bookcase,
  type BookItem,
  type DecorItem,
  type ShelfItem,
} from '../types/library';

export const BACKUP_VERSION = 1 as const;

export const DEFAULT_SETTINGS: AppSettings = {
  id: 'singleton',
  themeMode: 'auto',
  rainVolume: 0.45,
  yearlyGoal: 24,
  seeded: false,
};

export type SettingsPatch = Partial<Omit<AppSettings, 'id'>>;

export interface BuildBackupPayloadInput {
  bookcases: readonly Bookcase[];
  items: readonly ShelfItem[];
  settings: AppSettings;
  covers: readonly BackupCover[];
  exportedAt?: string;
}

export const MAX_SHELF_GAP = 1200;

function normalizeGapBefore(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  const rounded = Math.round(Math.min(MAX_SHELF_GAP, Math.max(0, value)));
  return rounded > 0 ? rounded : undefined;
}

function cloneItem(item: ShelfItem): ShelfItem {
  const gapBefore = normalizeGapBefore(item.gapBefore);
  if (item.kind === 'book') {
    const clone: BookItem = { ...item, quotes: [...item.quotes] };
    if (gapBefore === undefined) delete clone.gapBefore;
    else clone.gapBefore = gapBefore;
    return clone;
  }
  const clone: DecorItem = { ...item };
  if (gapBefore === undefined) delete clone.gapBefore;
  else clone.gapBefore = gapBefore;
  return clone;
}

/**
 * Saf yedek nesnesi üretir. DOM veya IndexedDB erişimi yoktur.
 * Kapak data URL'leri çağıran tarafından hazırlanır.
 */
export function buildBackupPayload(input: BuildBackupPayloadInput): BackupPayload {
  return {
    version: BACKUP_VERSION,
    exportedAt: input.exportedAt ?? new Date().toISOString(),
    bookcases: input.bookcases.map((bookcase) => ({ ...bookcase })),
    items: input.items.map(cloneItem),
    settings: { ...input.settings },
    covers: input.covers.map((cover) => ({ ...cover })),
  };
}

/** Blob içeriğini base64 kodlu data URL'ye çevirir. Tarayıcı ortamı gerekir. */
export function blobToDataUrl(blob: Blob): Promise<string> {
  if (typeof FileReader === 'undefined') {
    return Promise.reject(new Error('Dosya okuma bu ortamda desteklenmiyor.'));
  }
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Kapak verisi okunamadı.'));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error('Kapak verisi okunamadı.'));
    reader.readAsDataURL(blob);
  });
}

/** Base64 kodlu görsel data URL'sini Blob'a çevirir. */
export function dataUrlToBlob(dataUrl: string): { blob: Blob; mimeType: string } {
  const match = /^data:(image\/[a-z0-9.+-]+);base64,([a-z0-9+/=\s]+)$/i.exec(dataUrl.trim());
  if (!match) {
    throw new Error('Kapak data URL biçimi geçersiz.');
  }
  const mimeType = match[1]!.toLowerCase();
  const binary = atob(match[2]!.replace(/\s+/g, ''));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return { blob: new Blob([bytes], { type: mimeType }), mimeType };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function fail(message: string): never {
  throw new Error(`Yedek dosyası geçersiz. ${message}`);
}

function readString(value: unknown, field: string, allowEmpty = false): string {
  if (typeof value !== 'string') fail(`${field} metin olmalı.`);
  const trimmed = value.trim();
  if (!allowEmpty && trimmed.length === 0) fail(`${field} boş olamaz.`);
  return allowEmpty ? value : trimmed;
}

function readOptionalString(value: unknown, field: string): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') fail(`${field} metin olmalı.`);
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function readFiniteNumber(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) fail(`${field} sayı olmalı.`);
  return value;
}

function readInteger(value: unknown, field: string, min: number, max: number): number {
  const number = readFiniteNumber(value, field);
  if (!Number.isInteger(number) || number < min || number > max) {
    fail(`${field} ${min} ile ${max} arasında tam sayı olmalı.`);
  }
  return number;
}

function readHexColor(value: unknown, field: string): string {
  const color = readString(value, field);
  if (!/^#[0-9a-fA-F]{6}$/.test(color)) fail(`${field} altı haneli hex renk olmalı.`);
  return color.toUpperCase();
}

function readEnum<T extends string>(value: unknown, values: readonly T[], field: string): T {
  if (typeof value !== 'string' || !(values as readonly string[]).includes(value)) {
    fail(`${field} tanınmıyor.`);
  }
  return value as T;
}

function parseBookcase(value: unknown, index: number): Bookcase {
  if (!isRecord(value)) fail(`${index + 1}. kitaplık nesne olmalı.`);
  return {
    id: readString(value.id, 'Kitaplık kimliği'),
    name: readString(value.name, 'Kitaplık adı'),
    order: readInteger(value.order, 'Kitaplık sırası', 0, 10_000),
    shelfCount: readInteger(value.shelfCount, 'Raf sayısı', 1, MAX_SHELVES_PER_BOOKCASE),
  };
}

function parseBookItem(value: Record<string, unknown>): BookItem {
  const status = readEnum(value.status, BOOK_STATUSES, 'Okuma durumu');
  const rating = readFiniteNumber(value.rating, 'Puan');
  if (rating < 0 || rating > 5) fail('Puan 0 ile 5 arasında olmalı.');

  const heightPx = Math.min(166, Math.max(140, readInteger(value.heightPx, 'Kitap yüksekliği', 1, 100_000)));
  const publishedYear =
    value.publishedYear === undefined || value.publishedYear === null
      ? undefined
      : readInteger(value.publishedYear, 'Yayın yılı', 1, 3000);

  if (!Array.isArray(value.quotes) || value.quotes.some((quote) => typeof quote !== 'string')) {
    fail('Alıntılar metin listesi olmalı.');
  }
  const quotes = (value.quotes as string[]).map((quote) => quote.trim()).filter((quote) => quote.length > 0);

  const item: BookItem = {
    kind: 'book',
    id: readString(value.id, 'Kitap kimliği'),
    bookcaseId: readString(value.bookcaseId, 'Kitaplık kimliği'),
    shelfIndex: readInteger(value.shelfIndex, 'Raf sırası', 0, MAX_SHELVES_PER_BOOKCASE - 1),
    order: readInteger(value.order, 'Kitap sırası', 0, 100_000),
    title: readString(value.title, 'Kitap adı'),
    author: readString(value.author, 'Yazar adı'),
    pages: readInteger(value.pages, 'Sayfa sayısı', 1, 20_000),
    summary: readString(value.summary, 'Özet', true).trim(),
    status,
    rating,
    notes: readString(value.notes, 'Notlar', true).trim(),
    quotes,
    spineColor: readHexColor(value.spineColor, 'Sırt rengi'),
    spineAccent: readHexColor(value.spineAccent, 'Sırt vurgusu'),
    spineTextColor: readHexColor(value.spineTextColor, 'Sırt yazı rengi'),
    heightPx,
    createdAt: readString(value.createdAt, 'Oluşturma tarihi'),
  };

  const isbn = readOptionalString(value.isbn, 'ISBN');
  const finishedAt = readOptionalString(value.finishedAt, 'Bitirme tarihi');
  const coverBlobId = readOptionalString(value.coverBlobId, 'Kapak kimliği');
  const coverUrl = readOptionalString(value.coverUrl, 'Kapak adresi');
  const gapBefore = normalizeGapBefore(value.gapBefore);
  if (gapBefore !== undefined) item.gapBefore = gapBefore;
  if (isbn !== undefined) item.isbn = isbn;
  if (publishedYear !== undefined) item.publishedYear = publishedYear;
  if (finishedAt !== undefined) item.finishedAt = finishedAt;
  if (coverBlobId !== undefined) item.coverBlobId = coverBlobId;
  if (coverUrl !== undefined) item.coverUrl = coverUrl;
  if (typeof value.isDemo === 'boolean') item.isDemo = value.isDemo;

  return item;
}

function parseDecorItem(value: Record<string, unknown>): DecorItem {
  const item: DecorItem = {
    kind: 'decor',
    id: readString(value.id, 'Dekor kimliği'),
    bookcaseId: readString(value.bookcaseId, 'Kitaplık kimliği'),
    shelfIndex: readInteger(value.shelfIndex, 'Raf sırası', 0, MAX_SHELVES_PER_BOOKCASE - 1),
    order: readInteger(value.order, 'Dekor sırası', 0, 100_000),
    decorType: readEnum(value.decorType, DECOR_TYPES, 'Dekor türü'),
  };
  const gapBefore = normalizeGapBefore(value.gapBefore);
  if (gapBefore !== undefined) item.gapBefore = gapBefore;
  if (typeof value.lit === 'boolean') item.lit = value.lit;
  return item;
}

function parseItem(value: unknown, index: number): ShelfItem {
  if (!isRecord(value)) fail(`${index + 1}. öğe nesne olmalı.`);
  if (value.kind === 'book') return parseBookItem(value);
  if (value.kind === 'decor') return parseDecorItem(value);
  return fail(`${index + 1}. öğenin türü tanınmıyor.`);
}

function parseSettings(value: unknown): AppSettings {
  if (!isRecord(value)) fail('Ayarlar nesne olmalı.');
  if (value.id !== 'singleton') fail('Ayar kimliği singleton olmalı.');
  const rainVolume = readFiniteNumber(value.rainVolume, 'Yağmur sesi');
  if (rainVolume < 0 || rainVolume > 1) fail('Yağmur sesi 0 ile 1 arasında olmalı.');
  return {
    id: 'singleton',
    themeMode: readEnum(value.themeMode, THEME_MODES, 'Tema modu'),
    rainVolume,
    yearlyGoal: readInteger(value.yearlyGoal, 'Yıllık hedef', 1, 10_000),
    seeded: typeof value.seeded === 'boolean' ? value.seeded : false,
  };
}

function parseCover(value: unknown, index: number): BackupCover {
  if (!isRecord(value)) fail(`${index + 1}. kapak nesne olmalı.`);
  const id = readString(value.id, 'Kapak kimliği');
  const mimeType = readString(value.mimeType, 'Kapak türü').toLowerCase();
  if (!mimeType.startsWith('image/')) fail(`${index + 1}. kapak türü görsel olmalı.`);
  const updatedAt = readFiniteNumber(value.updatedAt, 'Kapak güncelleme zamanı');
  const dataUrl = readString(value.dataUrl, 'Kapak verisi');
  if (!/^data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=\s]+$/i.test(dataUrl)) {
    fail(`${index + 1}. kapak data URL biçimi geçersiz.`);
  }
  return { id, mimeType, updatedAt, dataUrl };
}

/**
 * Ham JSON değerini doğrular ve temiz bir yedek nesnesine dönüştürür.
 * Bilinmeyen alanları atar. Geçersiz yapıda açıklayıcı hata fırlatır.
 */
export function parseBackupPayload(raw: unknown): BackupPayload {
  if (!isRecord(raw)) fail('Kök değer nesne olmalı.');
  if (raw.version !== BACKUP_VERSION) fail(`Sürüm ${BACKUP_VERSION} olmalı.`);

  const exportedAt = readString(raw.exportedAt, 'Dışa aktarma tarihi');
  if (Number.isNaN(Date.parse(exportedAt))) fail('Dışa aktarma tarihi geçersiz.');

  if (!Array.isArray(raw.bookcases) || raw.bookcases.length === 0) {
    fail('En az bir kitaplık gerekli.');
  }
  if (!Array.isArray(raw.items)) fail('Öğe listesi dizi olmalı.');
  if (!Array.isArray(raw.covers)) fail('Kapak listesi dizi olmalı.');

  const bookcases = raw.bookcases.map(parseBookcase);
  const items = raw.items.map(parseItem);
  const covers = raw.covers.map(parseCover);
  const settings = parseSettings(raw.settings);

  const bookcaseIds = new Set<string>();
  for (const bookcase of bookcases) {
    if (bookcaseIds.has(bookcase.id)) fail(`Kitap dolabı kimliği tekrar ediyor: ${bookcase.id}`);
    bookcaseIds.add(bookcase.id);
  }

  const itemIds = new Set<string>();
  for (const item of items) {
    if (itemIds.has(item.id)) fail(`Öğe kimliği tekrar ediyor: ${item.id}`);
    itemIds.add(item.id);

    const bookcase = bookcases.find((candidate) => candidate.id === item.bookcaseId);
    if (!bookcase) fail(`${item.id} öğesinin kitaplığı bulunamadı.`);
    if (item.shelfIndex >= bookcase.shelfCount) {
      fail(`${item.id} öğesinin raf sırası kitaplık sınırını aşıyor.`);
    }
  }

  const coverIds = new Set<string>();
  for (const cover of covers) {
    if (coverIds.has(cover.id)) fail(`Kapak kimliği tekrar ediyor: ${cover.id}`);
    coverIds.add(cover.id);
  }

  return {
    version: BACKUP_VERSION,
    exportedAt,
    bookcases,
    items,
    settings,
    covers,
  };
}

/** JSON metnini ayrıştırır ve doğrular. */
export function parseBackupJson(json: string): BackupPayload {
  let raw: unknown;
  try {
    raw = JSON.parse(json) as unknown;
  } catch {
    fail('JSON metni okunamadı.');
  }
  return parseBackupPayload(raw);
}

/** Ayar yamasını güvenli değerlere sıkıştırır. */
export function sanitizeSettingsPatch(patch: SettingsPatch): SettingsPatch {
  const clean: SettingsPatch = {};
  if (patch.themeMode !== undefined) {
    if (!(THEME_MODES as readonly string[]).includes(patch.themeMode)) {
      throw new Error('Tema modu tanınmıyor.');
    }
    clean.themeMode = patch.themeMode;
  }
  if (patch.rainVolume !== undefined) {
    if (!Number.isFinite(patch.rainVolume)) throw new Error('Yağmur sesi sayı olmalı.');
    clean.rainVolume = Math.min(1, Math.max(0, patch.rainVolume));
  }
  if (patch.yearlyGoal !== undefined) {
    if (!Number.isFinite(patch.yearlyGoal)) throw new Error('Yıllık hedef sayı olmalı.');
    clean.yearlyGoal = Math.min(10_000, Math.max(1, Math.round(patch.yearlyGoal)));
  }
  if (patch.seeded !== undefined) {
    if (typeof patch.seeded !== 'boolean') throw new Error('Başlangıç ayarı mantıksal olmalı.');
    clean.seeded = patch.seeded;
  }
  return clean;
}
