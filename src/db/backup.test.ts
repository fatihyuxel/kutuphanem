import { describe, expect, it } from 'vitest';
import { createSeedLibrary, SEED_ITEMS } from '../data/seedLibrary';
import type { BackupPayload, BookItem } from '../types/library';
import {
  buildBackupPayload,
  dataUrlToBlob,
  parseBackupJson,
  parseBackupPayload,
  sanitizeSettingsPatch,
} from './backup';

const SAMPLE_DATA_URL = 'data:image/webp;base64,UklGRg==';

function makePayload(): BackupPayload {
  const seed = createSeedLibrary();
  const firstBook = SEED_ITEMS.find((item): item is BookItem => item.kind === 'book')!;
  return buildBackupPayload({
    bookcases: seed.bookcases,
    items: [firstBook],
    settings: seed.settings,
    covers: [
      {
        id: 'cover-1',
        mimeType: 'image/webp',
        updatedAt: 1_700_000_000_000,
        dataUrl: SAMPLE_DATA_URL,
      },
    ],
    exportedAt: '2026-12-31T10:00:00.000Z',
  });
}

describe('buildBackupPayload', () => {
  it('saf yedek nesnesi üretir ve girdiyi kopyalar', () => {
    const seed = createSeedLibrary();
    const book = seed.items.find((item): item is BookItem => item.kind === 'book')!;
    const payload = buildBackupPayload({
      bookcases: seed.bookcases,
      items: [book],
      settings: seed.settings,
      covers: [],
      exportedAt: '2026-12-31T10:00:00.000Z',
    });

    expect(payload.version).toBe(1);
    expect(payload.exportedAt).toBe('2026-12-31T10:00:00.000Z');
    expect(payload.bookcases).toHaveLength(3);
    expect(payload.items).toHaveLength(1);
    expect(payload.settings).toEqual(seed.settings);

    book.quotes.push('Sonradan eklenen alıntı');
    seed.bookcases[0]!.name = 'Değişti';
    expect(payload.items[0]).toMatchObject({ kind: 'book', quotes: book.quotes.slice(0, -1) });
    expect(payload.bookcases[0]!.name).toBe('1. Kitaplık — Okuduklarım');
  });
});

describe('parseBackupPayload', () => {
  it('geçerli yedeği olduğu gibi kabul eder', () => {
    const payload = makePayload();
    expect(parseBackupPayload(payload)).toEqual(payload);
    expect(parseBackupJson(JSON.stringify(payload))).toEqual(payload);
  });

  it('bilinmeyen alanları atar ve yükseklik değerini sınırlar', () => {
    const payload = makePayload() as BackupPayload & { extra?: string };
    const raw = JSON.parse(JSON.stringify(payload)) as Record<string, unknown>;
    raw.extra = 'atılmalı';
    const items = raw.items as Record<string, unknown>[];
    items[0]!.heightPx = 400;
    items[0]!.extra = 'atılmalı';

    const parsed = parseBackupPayload(raw);
    expect('extra' in parsed).toBe(false);
    expect((parsed.items[0] as BookItem).heightPx).toBe(166);
    expect('extra' in parsed.items[0]!).toBe(false);
  });

  it('bozuk sürüm, JSON ve eksik alanları reddeder', () => {
    expect(() => parseBackupPayload(null)).toThrow(/Yedek dosyası geçersiz/);
    expect(() => parseBackupJson('{bozuk json')).toThrow(/Yedek dosyası geçersiz/);
    expect(() => parseBackupJson('[]')).toThrow(/Yedek dosyası geçersiz/);

    const wrongVersion = { ...makePayload(), version: 2 };
    expect(() => parseBackupPayload(wrongVersion)).toThrow(/Sürüm 1/);

    const missingCases = JSON.parse(JSON.stringify(makePayload())) as BackupPayload;
    delete (missingCases.items[0] as Partial<BookItem>).title;
    expect(() => parseBackupPayload(missingCases)).toThrow(/Kitap adı/);
  });

  it('tekrarlanan kimlikleri, geçersiz rafı ve hatalı puanı reddeder', () => {
    const duplicateItem = makePayload();
    duplicateItem.items.push({ ...(duplicateItem.items[0] as BookItem) });
    expect(() => parseBackupPayload(duplicateItem)).toThrow(/Öğe kimliği tekrar ediyor/);

    const badShelf = makePayload();
    (badShelf.items[0] as BookItem).shelfIndex = 4;
    expect(() => parseBackupPayload(badShelf)).toThrow(/Raf sırası/);

    const wrongBookcase = makePayload();
    (wrongBookcase.items[0] as BookItem).bookcaseId = 'bc-yok';
    expect(() => parseBackupPayload(wrongBookcase)).toThrow(/kitaplığı bulunamadı/);

    const badRating = makePayload();
    (badRating.items[0] as BookItem).rating = 7;
    expect(() => parseBackupPayload(badRating)).toThrow(/Puan/);

    const badCover = makePayload();
    badCover.covers[0]!.dataUrl = 'https://example.com/kapak.jpg';
    expect(() => parseBackupPayload(badCover)).toThrow(/data URL/);
  });
});

describe('dataUrlToBlob', () => {
  it('base64 verisini doğru MIME türüyle Blob nesnesine çevirir', async () => {
    const { blob, mimeType } = dataUrlToBlob('data:image/png;base64,AAECAw==');
    expect(mimeType).toBe('image/png');
    expect(blob.type).toBe('image/png');
    expect(Array.from(new Uint8Array(await blob.arrayBuffer()))).toEqual([0, 1, 2, 3]);
    expect(() => dataUrlToBlob('data:text/plain;base64,AAAA')).toThrow(/geçersiz/);
  });
});

describe('sanitizeSettingsPatch', () => {
  it('ses seviyesini ve hedefi güvenli aralığa sıkıştırır', () => {
    expect(sanitizeSettingsPatch({ rainVolume: 2, yearlyGoal: 0 })).toEqual({
      rainVolume: 1,
      yearlyGoal: 1,
    });
    expect(sanitizeSettingsPatch({ rainVolume: -1, yearlyGoal: 24.6, themeMode: 'evening' })).toEqual({
      rainVolume: 0,
      yearlyGoal: 25,
      themeMode: 'evening',
    });
    expect(sanitizeSettingsPatch({})).toEqual({});
  });

  it('geçersiz türleri reddeder', () => {
    expect(() => sanitizeSettingsPatch({ themeMode: 'gece' as never })).toThrow(/Tema modu/);
    expect(() => sanitizeSettingsPatch({ rainVolume: Number.NaN })).toThrow(/Yağmur sesi/);
    expect(() => sanitizeSettingsPatch({ seeded: 'evet' as never })).toThrow(/Başlangıç ayarı/);
  });
});
