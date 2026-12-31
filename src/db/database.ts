// Kütüphanem IndexedDB katmanı. Dexie v1 şeması ve tüm CRUD işlemleri.
import Dexie, { type Table } from 'dexie';
import {
  MAX_SHELVES_PER_BOOKCASE,
  type AppSettings,
  type BackupCover,
  type BackupPayload,
  type Bookcase,
  type BookItem,
  type CoverAsset,
  type ShelfItem,
} from '../types/library';
import { createSeedLibrary, SEED_SETTINGS } from '../data/seedLibrary';
import { DuplicateBookError, findDuplicateBook } from '../utils/bookDuplicate';
import { compactSourceShelfAfterRemoval, SHELF_MAX_GAP } from '../utils/shelfLayout';
import {
  blobToDataUrl,
  buildBackupPayload,
  dataUrlToBlob,
  DEFAULT_SETTINGS,
  parseBackupJson,
  parseBackupPayload,
  sanitizeSettingsPatch,
  type SettingsPatch,
} from './backup';

export class KutuphanemDatabase extends Dexie {
  // declare: sınıf alanı emit edilmez. Dexie tabloları super() içinde atar.
  declare bookcases: Table<Bookcase, string>;
  declare items: Table<ShelfItem, string>;
  declare covers: Table<CoverAsset, string>;
  declare settings: Table<AppSettings, string>;

  constructor() {
    super('kutuphanemDB');
    this.version(1).stores({
      bookcases: 'id, order',
      items: 'id, bookcaseId, shelfIndex, order, kind, status',
      covers: 'id',
      settings: 'id',
    });
  }
}

export const db = new KutuphanemDatabase();

// Saf yedek yardımcısı DOM'suz test edilebilir. database üzerinden de erişilebilir.
export { buildBackupPayload } from './backup';
export type { BuildBackupPayloadInput } from './backup';

export type NewBookInput = Omit<BookItem, 'id' | 'kind' | 'order' | 'createdAt'> & {
  id?: string;
  order?: number;
  createdAt?: string;
};

export type BookPatch = Partial<
  Omit<BookItem, 'id' | 'kind' | 'bookcaseId' | 'shelfIndex' | 'order' | 'createdAt'>
>;

export type ShelfLayoutUpdate = Pick<ShelfItem, 'id' | 'order' | 'gapBefore'>;

function storedGapBefore(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.min(SHELF_MAX_GAP, Math.max(0, Math.round(value)));
}

function storedOrder(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}

function createId(prefix: string): string {
  const uuid = globalThis.crypto?.randomUUID?.();
  if (uuid) return `${prefix}-${uuid}`;
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function compareBookcases(left: Bookcase, right: Bookcase): number {
  return left.order - right.order || left.id.localeCompare(right.id);
}

function compareShelfItems(left: ShelfItem, right: ShelfItem): number {
  return (
    left.bookcaseId.localeCompare(right.bookcaseId) ||
    left.shelfIndex - right.shelfIndex ||
    left.order - right.order ||
    left.id.localeCompare(right.id)
  );
}

function assertShelfIndex(shelfIndex: number, shelfCount: number): void {
  if (!Number.isInteger(shelfIndex) || shelfIndex < 0 || shelfIndex >= shelfCount) {
    throw new Error('Raf sırası bu kitaplık için geçersiz.');
  }
}

async function getShelfItems(bookcaseId: string, shelfIndex: number): Promise<ShelfItem[]> {
  const items = await db.items
    .where('bookcaseId')
    .equals(bookcaseId)
    .filter((item) => item.shelfIndex === shelfIndex)
    .toArray();
  return items.sort((left, right) => left.order - right.order || left.id.localeCompare(right.id));
}

/** İlk açılışta kitaplık boşsa demo verileri yazar. Yeni kayıt eklendiyse true döner. */
export async function seedInitialLibraryIfEmpty(): Promise<boolean> {
  return db.transaction('rw', db.bookcases, db.items, db.settings, async () => {
    const bookcaseCount = await db.bookcases.count();
    const itemCount = await db.items.count();
    const existingSettings = await db.settings.get('singleton');

    if (bookcaseCount === 0 && itemCount === 0) {
      const seed = createSeedLibrary();
      await db.bookcases.bulkPut(seed.bookcases);
      await db.items.bulkPut(seed.items);
      await db.settings.put({
        ...SEED_SETTINGS,
        ...(existingSettings ?? {}),
        id: 'singleton',
        seeded: true,
      });
      return true;
    }

    if (!existingSettings) {
      await db.settings.put({ ...DEFAULT_SETTINGS, seeded: true });
    } else if (!existingSettings.seeded) {
      await db.settings.put({ ...existingSettings, id: 'singleton', seeded: true });
    }
    return false;
  });
}

export async function getSettings(): Promise<AppSettings> {
  const existing = await db.settings.get('singleton');
  return existing ? { ...DEFAULT_SETTINGS, ...existing, id: 'singleton' } : { ...DEFAULT_SETTINGS };
}

export async function updateSettings(patch: SettingsPatch): Promise<AppSettings> {
  const clean = sanitizeSettingsPatch(patch);
  return db.transaction('rw', db.settings, async () => {
    const existing = await db.settings.get('singleton');
    const next: AppSettings = {
      ...DEFAULT_SETTINGS,
      ...(existing ?? {}),
      ...clean,
      id: 'singleton',
    };
    await db.settings.put(next);
    return next;
  });
}

/** Rafların sonuna yeni bir kitap ekler. Sıra verilmezse raf sonuna konur. */
export async function addBook(input: NewBookInput): Promise<BookItem> {
  return db.transaction('rw', db.bookcases, db.items, async () => {
    const bookcase = await db.bookcases.get(input.bookcaseId);
    if (!bookcase) throw new Error('Kitap eklenecek kitaplık bulunamadı.');
    assertShelfIndex(input.shelfIndex, bookcase.shelfCount);

    const existingBooks = await db.items.where('kind').equals('book').toArray();
    const duplicate = findDuplicateBook(existingBooks as BookItem[], {
      title: input.title,
      author: input.author,
      isbn: input.isbn,
    });
    if (duplicate) throw new DuplicateBookError(duplicate);

    let order = input.order;
    if (order === undefined) {
      const shelfItems = await getShelfItems(input.bookcaseId, input.shelfIndex);
      order = shelfItems.reduce((highest, item) => Math.max(highest, item.order), -1) + 1;
    }

    const book: BookItem = {
      ...input,
      id: input.id ?? createId('book'),
      kind: 'book',
      order,
      gapBefore: storedGapBefore(input.gapBefore),
      quotes: [...input.quotes],
      createdAt: input.createdAt ?? new Date().toISOString(),
    };
    await db.items.add(book);
    return book;
  });
}

/** Kitabın içerik alanlarını günceller. Raf değişikliği için moveItemToShelf kullanılır. */
export async function updateBook(id: string, patch: BookPatch): Promise<BookItem> {
  return db.transaction('rw', db.items, async () => {
    const existing = await db.items.get(id);
    if (!existing) throw new Error('Güncellenecek kitap bulunamadı.');
    if (existing.kind !== 'book') throw new Error('Yalnızca kitaplar güncellenebilir.');

    const updated: BookItem = {
      ...existing,
      ...patch,
      id: existing.id,
      kind: 'book',
      bookcaseId: existing.bookcaseId,
      shelfIndex: existing.shelfIndex,
      order: existing.order,
      createdAt: existing.createdAt,
      quotes: patch.quotes ? [...patch.quotes] : [...existing.quotes],
    };

    if (
      updated.title !== existing.title ||
      updated.author !== existing.author ||
      (updated.isbn ?? '') !== (existing.isbn ?? '')
    ) {
      const existingBooks = await db.items.where('kind').equals('book').toArray();
      const duplicate = findDuplicateBook(
        existingBooks as BookItem[],
        { title: updated.title, author: updated.author, isbn: updated.isbn },
        id,
      );
      if (duplicate) throw new DuplicateBookError(duplicate);
    }

    await db.items.put(updated);
    return updated;
  });
}

/** Öğeyi siler. Kitaba bağlı kapak varsa kapak da silinir. */
export async function deleteItem(id: string): Promise<void> {
  await db.transaction('rw', db.items, db.covers, async () => {
    const item = await db.items.get(id);
    if (!item) return;
    if (item.kind === 'book' && item.coverBlobId) {
      await db.covers.delete(item.coverBlobId);
    }
    await db.items.delete(id);
    const shelfItems = await getShelfItems(item.bookcaseId, item.shelfIndex);
    const remaining = compactSourceShelfAfterRemoval(shelfItems, id);
    if (remaining.length > 0) await db.items.bulkPut(remaining);
  });
}

export async function saveCoverBlob(id: string, blob: Blob, mimeType?: string): Promise<CoverAsset> {
  const asset: CoverAsset = {
    id,
    blob,
    mimeType: mimeType?.trim() || blob.type || 'image/webp',
    updatedAt: Date.now(),
  };
  await db.covers.put(asset);
  return asset;
}

export async function getCoverBlob(id: string): Promise<Blob | null> {
  const asset = await db.covers.get(id);
  return asset?.blob ?? null;
}

export async function deleteCoverBlob(id: string): Promise<void> {
  await db.covers.delete(id);
}

/** Raf öğelerini verilen kimlik sırasına göre yeniden dizer. */
export async function reorderShelfItems(
  bookcaseId: string,
  shelfIndex: number,
  orderedIds: readonly string[],
): Promise<ShelfItem[]> {
  return db.transaction('rw', db.items, async () => {
    const shelfItems = await getShelfItems(bookcaseId, shelfIndex);
    const byId = new Map(shelfItems.map((item) => [item.id, item]));
    const seen = new Set<string>();
    const next: ShelfItem[] = [];

    for (const id of orderedIds) {
      const item = byId.get(id);
      if (item && !seen.has(id)) {
        seen.add(id);
        next.push(item);
      }
    }
    for (const item of shelfItems) {
      if (!seen.has(item.id)) next.push(item);
    }

    const ordered = next.map((item, index) => ({ ...item, order: index }));
    await db.items.bulkPut(ordered);
    return ordered;
  });
}

/**
 * Sürükle-bırak sonucunu tek işlemde kaydeder. Hedef rafın sırası ve boşlukları
 * targetLayout içinden yazılır. Raf değişiyorsa kaynak raf sourceLayout ile sıkıştırılır.
 */
export async function applyShelfLayoutMove(
  itemId: string,
  targetBookcaseId: string,
  targetShelfIndex: number,
  targetLayout: readonly ShelfLayoutUpdate[],
  sourceLayout?: readonly ShelfLayoutUpdate[],
): Promise<ShelfItem | null> {
  return db.transaction('rw', db.bookcases, db.items, async () => {
    const item = await db.items.get(itemId);
    if (!item) return null;

    const targetBookcase = await db.bookcases.get(targetBookcaseId);
    if (!targetBookcase) throw new Error('Hedef kitaplık bulunamadı.');
    assertShelfIndex(targetShelfIndex, targetBookcase.shelfCount);

    const sourceBookcaseId = item.bookcaseId;
    const sourceShelfIndex = item.shelfIndex;
    const sourceItems = await getShelfItems(sourceBookcaseId, sourceShelfIndex);
    const sourceById = new Map(sourceItems.map((entry) => [entry.id, entry]));
    const updates = new Map<string, ShelfItem>();

    if (sourceLayout) {
      for (const entry of sourceLayout) {
        if (entry.id === itemId) continue;
        const existing = sourceById.get(entry.id);
        if (!existing) continue;
        updates.set(entry.id, {
          ...existing,
          order: storedOrder(entry.order),
          gapBefore: storedGapBefore(entry.gapBefore),
        } as ShelfItem);
      }
    }

    for (const entry of targetLayout) {
      const existing =
        entry.id === itemId
          ? item
          : updates.get(entry.id) ?? (await db.items.get(entry.id));
      if (!existing) continue;
      updates.set(entry.id, {
        ...existing,
        bookcaseId: targetBookcaseId,
        shelfIndex: targetShelfIndex,
        order: storedOrder(entry.order),
        gapBefore: storedGapBefore(entry.gapBefore),
      } as ShelfItem);
    }

    if (updates.size > 0) await db.items.bulkPut([...updates.values()]);
    return updates.get(itemId) ?? null;
  });
}

/**
 * Öğeyi başka bir rafa taşır. Aynı raf içinde targetIndex sıralamayı belirler.
 * Kaynak ve hedef rafların sırası ile boşlukları korunur.
 */
export async function moveItemToShelf(
  itemId: string,
  targetBookcaseId: string,
  targetShelfIndex: number,
  targetIndex?: number,
): Promise<ShelfItem | null> {
  return db.transaction('rw', db.bookcases, db.items, async () => {
    const item = await db.items.get(itemId);
    if (!item) return null;

    const targetBookcase = await db.bookcases.get(targetBookcaseId);
    if (!targetBookcase) throw new Error('Hedef kitaplık bulunamadı.');
    assertShelfIndex(targetShelfIndex, targetBookcase.shelfCount);

    const requestedIndex = targetIndex === undefined ? undefined : Math.max(0, Math.floor(targetIndex));
    const sameShelf = item.bookcaseId === targetBookcaseId && item.shelfIndex === targetShelfIndex;

    if (sameShelf) {
      const shelfItems = await getShelfItems(targetBookcaseId, targetShelfIndex);
      const withoutItem = compactSourceShelfAfterRemoval(shelfItems, itemId);
      const insertAt =
        requestedIndex === undefined
          ? withoutItem.length
          : Math.min(requestedIndex, withoutItem.length);
      const moved: ShelfItem = { ...item, order: insertAt, gapBefore: 0 } as ShelfItem;
      withoutItem.splice(insertAt, 0, moved);
      const ordered = withoutItem.map((entry, index) => ({
        ...entry,
        order: index,
        gapBefore: storedGapBefore(entry.gapBefore),
      })) as ShelfItem[];
      await db.items.bulkPut(ordered);
      return ordered[insertAt] ?? null;
    }

    const sourceItems = await getShelfItems(item.bookcaseId, item.shelfIndex);
    const sourceRemaining = compactSourceShelfAfterRemoval(sourceItems, itemId);

    const targetItems = (await getShelfItems(targetBookcaseId, targetShelfIndex)).filter(
      (entry) => entry.id !== itemId,
    );
    const insertAt =
      requestedIndex === undefined
        ? targetItems.length
        : Math.min(requestedIndex, targetItems.length);
    const moved: ShelfItem = {
      ...item,
      bookcaseId: targetBookcaseId,
      shelfIndex: targetShelfIndex,
      order: insertAt,
      gapBefore: 0,
    } as ShelfItem;
    targetItems.splice(insertAt, 0, moved);
    const orderedTarget = targetItems.map((entry, index) => ({
      ...entry,
      order: index,
      gapBefore: storedGapBefore(entry.gapBefore),
    })) as ShelfItem[];

    await db.items.bulkPut([...sourceRemaining, ...orderedTarget]);
    return orderedTarget[insertAt] ?? null;
  });
}

export async function addBookcase(name: string, shelfCount = MAX_SHELVES_PER_BOOKCASE): Promise<Bookcase> {
  const cleanName = name.trim();
  if (!cleanName) throw new Error('Kitaplık adı boş olamaz.');
  if (!Number.isInteger(shelfCount) || shelfCount < 1 || shelfCount > MAX_SHELVES_PER_BOOKCASE) {
    throw new Error('Raf sayısı 1 ile 4 arasında olmalı.');
  }

  return db.transaction('rw', db.bookcases, async () => {
    const bookcases = await db.bookcases.toArray();
    const order = bookcases.reduce((highest, bookcase) => Math.max(highest, bookcase.order), -1) + 1;
    const bookcase: Bookcase = {
      id: createId('bc'),
      name: cleanName,
      order,
      shelfCount,
    };
    await db.bookcases.add(bookcase);
    return bookcase;
  });
}

/** Kitaplığı, içindeki öğeleri ve bağlı kapakları siler. */
export async function deleteBookcase(bookcaseId: string): Promise<void> {
  await db.transaction('rw', db.bookcases, db.items, db.covers, async () => {
    const bookcase = await db.bookcases.get(bookcaseId);
    if (!bookcase) return;

    const items = await db.items.where('bookcaseId').equals(bookcaseId).toArray();
    const coverIds = items
      .filter((item): item is BookItem => item.kind === 'book' && Boolean(item.coverBlobId))
      .map((book) => book.coverBlobId!)
      .filter((id, index, list) => list.indexOf(id) === index);

    if (coverIds.length > 0) await db.covers.bulkDelete(coverIds);
    await db.items.bulkDelete(items.map((item) => item.id));
    await db.bookcases.delete(bookcaseId);
  });
}

/** isDemo işaretli kitapları ve kapaklarını kaldırır. Kullanıcı kitaplarına dokunmaz. */
export async function clearDemoBooks(): Promise<number> {
  return db.transaction('rw', db.items, db.covers, async () => {
    const demoBooks = await db.items
      .where('kind')
      .equals('book')
      .filter((item): item is BookItem => item.kind === 'book' && item.isDemo === true)
      .toArray();
    if (demoBooks.length === 0) return 0;

    const coverIds = demoBooks
      .map((book) => book.coverBlobId)
      .filter((id): id is string => typeof id === 'string' && id.length > 0);
    if (coverIds.length > 0) await db.covers.bulkDelete(coverIds);
    await db.items.bulkDelete(demoBooks.map((book) => book.id));

    const affectedShelves = new Map<string, { bookcaseId: string; shelfIndex: number; ids: Set<string> }>();
    for (const book of demoBooks) {
      const key = `${book.bookcaseId}:${book.shelfIndex}`;
      const entry = affectedShelves.get(key) ?? {
        bookcaseId: book.bookcaseId,
        shelfIndex: book.shelfIndex,
        ids: new Set<string>(),
      };
      entry.ids.add(book.id);
      affectedShelves.set(key, entry);
    }
    for (const shelf of affectedShelves.values()) {
      let remaining = await getShelfItems(shelf.bookcaseId, shelf.shelfIndex);
      for (const removedId of shelf.ids) {
        remaining = compactSourceShelfAfterRemoval(remaining, removedId);
      }
      if (remaining.length > 0) await db.items.bulkPut(remaining);
    }
    return demoBooks.length;
  });
}

/** Kitaplığı, öğeleri, ayarları ve kapakları base64 data URL olarak dışa aktarır. */
export async function exportLibraryBackup(): Promise<BackupPayload> {
  const [bookcases, items, covers, settings] = await Promise.all([
    db.bookcases.toArray(),
    db.items.toArray(),
    db.covers.toArray(),
    getSettings(),
  ]);

  const backupCovers: BackupCover[] = [];
  for (const cover of covers) {
    const dataUrl = await blobToDataUrl(cover.blob);
    backupCovers.push({
      id: cover.id,
      mimeType: cover.mimeType || cover.blob.type || 'image/webp',
      updatedAt: cover.updatedAt,
      dataUrl,
    });
  }

  return buildBackupPayload({
    bookcases: bookcases.sort(compareBookcases),
    items: items.sort(compareShelfItems),
    settings,
    covers: backupCovers,
  });
}

export async function exportLibraryBackupJson(): Promise<string> {
  const payload = await exportLibraryBackup();
  return JSON.stringify(payload, null, 2);
}

/**
 * Yedek JSON metnini veya doğrulanmış yedek nesnesini içeri aktarır.
 * Tüm yazma işlemleri tek bir transaction içinde yapılır.
 */
export async function importLibraryBackup(input: string | BackupPayload | unknown): Promise<BackupPayload> {
  const payload = typeof input === 'string' ? parseBackupJson(input) : parseBackupPayload(input);

  await db.transaction('rw', db.bookcases, db.items, db.covers, db.settings, async () => {
    await db.bookcases.clear();
    await db.items.clear();
    await db.covers.clear();
    await db.settings.clear();

    await db.bookcases.bulkPut(payload.bookcases);
    if (payload.items.length > 0) await db.items.bulkPut(payload.items);

    const coverAssets: CoverAsset[] = [];
    for (const cover of payload.covers) {
      const { blob, mimeType } = dataUrlToBlob(cover.dataUrl);
      coverAssets.push({ id: cover.id, blob, mimeType, updatedAt: cover.updatedAt });
    }
    if (coverAssets.length > 0) await db.covers.bulkPut(coverAssets);

    await db.settings.put({ ...payload.settings, id: 'singleton' });
  });

  return payload;
}
