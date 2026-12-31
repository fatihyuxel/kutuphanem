import { describe, expect, it } from 'vitest';
import type { BookItem, DecorItem } from '../types/library';
import { isValidIsbn } from '../utils/bookGeometry';
import { createSeedLibrary, SEED_BOOKCASES, SEED_ITEMS, SEED_SETTINGS } from './seedLibrary';

describe('seedLibrary', () => {
  it('üç kitaplık ve dört raflı düzen tanımlar', () => {
    expect(SEED_BOOKCASES.map((bookcase) => bookcase.id)).toEqual(['bc-1', 'bc-2', 'bc-3']);
    expect(SEED_BOOKCASES.map((bookcase) => bookcase.order)).toEqual([0, 1, 2]);
    expect(SEED_BOOKCASES.every((bookcase) => bookcase.shelfCount === 4)).toBe(true);
    expect(SEED_SETTINGS.seeded).toBe(true);
  });

  it('birinci kitaplıkta dört rafa yayılmış 12 demo kitap içerir', () => {
    const books = SEED_ITEMS.filter(
      (item): item is BookItem => item.kind === 'book' && item.bookcaseId === 'bc-1',
    );
    expect(books).toHaveLength(12);
    expect(books.every((book) => book.isDemo === true)).toBe(true);
    expect(books.every((book) => book.status === 'read')).toBe(true);
    expect(new Set(books.map((book) => book.id)).size).toBe(12);
    expect(new Set(books.map((book) => book.isbn)).size).toBe(12);

    for (const shelfIndex of [0, 1, 2, 3]) {
      const shelfBooks = books.filter((book) => book.shelfIndex === shelfIndex);
      expect(shelfBooks).toHaveLength(3);
    }

    for (const book of books) {
      expect(isValidIsbn(book.isbn ?? '')).toBe(true);
      expect(book.finishedAt).toMatch(/^2026-/);
      expect(book.finishedAt).toBeDefined();
      expect(Number.isNaN(Date.parse(book.finishedAt!))).toBe(false);
      expect(book.summary.length).toBeGreaterThan(80);
      expect(book.notes.length).toBeGreaterThan(20);
      expect(book.rating).toBeGreaterThanOrEqual(0);
      expect(book.rating).toBeLessThanOrEqual(5);
      expect(book.heightPx).toBeGreaterThanOrEqual(140);
      expect(book.heightPx).toBeLessThanOrEqual(166);
      expect(book.spineColor).toMatch(/^#[0-9A-F]{6}$/);
      expect(book.spineAccent).toMatch(/^#[0-9A-F]{6}$/);
      expect(book.spineTextColor).toMatch(/^#[0-9A-F]{6}$/);
    }
  });

  it('on iki ay boyunca dağılmış bitirme tarihleri içerir', () => {
    const books = SEED_ITEMS.filter((item): item is BookItem => item.kind === 'book');
    const months = new Set(books.map((book) => book.finishedAt!.slice(5, 7)));
    expect(months.size).toBeGreaterThanOrEqual(11);
  });

  it('dekorları istenen raflara yerleştirir', () => {
    const decor = SEED_ITEMS.filter((item): item is DecorItem => item.kind === 'decor');
    const byShelf = (shelfIndex: number): string[] =>
      decor
        .filter((item) => item.bookcaseId === 'bc-1' && item.shelfIndex === shelfIndex)
        .sort((left, right) => left.order - right.order)
        .map((item) => item.decorType);

    expect(byShelf(0)).toEqual(['candle', 'tulip-pot']);
    expect(byShelf(1)).toEqual(['lantern-hanging', 'cat-stack', 'turkish-tea', 'hourglass']);
    expect(byShelf(2)).toEqual(['turntable', 'terrarium']);
    expect(byShelf(3)).toEqual(['lantern-floor', 'typewriter', 'daisy-vase']);

    expect(decor.some((item) => item.bookcaseId === 'bc-2' && item.decorType === 'candle')).toBe(true);
    expect(decor.some((item) => item.bookcaseId === 'bc-3' && item.decorType === 'turkish-tea')).toBe(true);

    const otherBooks = SEED_ITEMS.filter(
      (item): item is BookItem => item.kind === 'book' && item.bookcaseId !== 'bc-1',
    );
    expect(otherBooks).toHaveLength(0);
  });

  it('her çağrıda bağımsız kopyalar döndürür', () => {
    const first = createSeedLibrary();
    const second = createSeedLibrary();
    expect(first).not.toBe(second);
    expect(first.items[0]).not.toBe(second.items[0]);
    expect(first.bookcases).toEqual(second.bookcases);
    expect(first.items).toEqual(second.items);

    const firstBook = first.items.find((item): item is BookItem => item.kind === 'book')!;
    firstBook.quotes.push('Yeni alıntı');
    const secondBook = second.items.find((item) => item.id === firstBook.id) as BookItem;
    expect(secondBook.quotes).not.toContain('Yeni alıntı');
  });
});
