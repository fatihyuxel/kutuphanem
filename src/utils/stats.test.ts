import { describe, expect, it } from 'vitest';
import type { BookItem, DecorItem } from '../types/library';
import { computeLibraryStats } from './stats';

function makeBook(overrides: Partial<BookItem> & Pick<BookItem, 'id' | 'title' | 'author'>): BookItem {
  return {
    kind: 'book',
    bookcaseId: 'bc-1',
    shelfIndex: 0,
    order: 0,
    pages: 200,
    summary: '',
    status: 'want',
    rating: 0,
    notes: '',
    quotes: [],
    spineColor: '#2A313E',
    spineAccent: '#D8A25E',
    spineTextColor: '#F7F1E5',
    heightPx: 150,
    createdAt: '2026-01-01T09:00:00.000Z',
    ...overrides,
  };
}

describe('computeLibraryStats', () => {
  const decor: DecorItem = {
    kind: 'decor',
    id: 'decor-1',
    bookcaseId: 'bc-1',
    shelfIndex: 0,
    order: 1,
    decorType: 'candle',
  };

  it('durumları, sayfaları, puan ortalamasını ve yıllık hedefi hesaplar', () => {
    const books: BookItem[] = [
      makeBook({
        id: 'b1',
        title: 'Bir',
        author: 'Oğuz Atay',
        pages: 300,
        status: 'read',
        rating: 5,
        finishedAt: '2026-02-10T12:00:00.000Z',
      }),
      makeBook({
        id: 'b2',
        title: 'İki',
        author: 'Oğuz Atay',
        pages: 400,
        status: 'read',
        rating: 3.5,
        finishedAt: '2026-02-20T12:00:00.000Z',
      }),
      makeBook({
        id: 'b3',
        title: 'Üç',
        author: 'Sabahattin Ali',
        status: 'read',
        rating: 0,
        finishedAt: '2026-11-05T12:00:00.000Z',
      }),
      makeBook({ id: 'b4', title: 'Dört', author: 'Yaşar Kemal', status: 'reading', rating: 4 }),
      makeBook({ id: 'b5', title: 'Beş', author: 'Yaşar Kemal', status: 'want' }),
      makeBook({
        id: 'b6',
        title: 'Eski yıl',
        author: 'Sabahattin Ali',
        status: 'read',
        finishedAt: '2025-12-31T12:00:00.000Z',
      }),
    ];

    const stats = computeLibraryStats([...books, decor], 4, new Date('2026-06-15T12:00:00.000Z'));

    expect(stats.totalBooks).toBe(6);
    expect(stats.readCount).toBe(4);
    expect(stats.readingCount).toBe(1);
    expect(stats.wantCount).toBe(1);
    expect(stats.totalPagesRead).toBe(1100);
    expect(stats.averageRating).toBe(4.2);
    expect(stats.ratedCount).toBe(3);
    expect(stats.finishedThisYear).toBe(3);
    expect(stats.goalProgress).toBe(0.75);
    expect(stats.monthlyCounts[1]).toBe(2);
    expect(stats.monthlyCounts[10]).toBe(1);
    expect(stats.monthlyCounts.reduce((sum, count) => sum + count, 0)).toBe(3);
    expect(stats.topAuthors[0]).toEqual({ author: 'Oğuz Atay', count: 2 });
    expect(stats.topAuthors).toHaveLength(3);
  });

  it('boş kitaplıkta güvenli sıfır değerler döner', () => {
    const stats = computeLibraryStats([decor], 0, new Date('2026-03-01T12:00:00.000Z'));

    expect(stats.totalBooks).toBe(0);
    expect(stats.averageRating).toBe(0);
    expect(stats.yearlyGoal).toBe(1);
    expect(stats.goalProgress).toBe(0);
    expect(stats.monthlyCounts).toEqual(new Array(12).fill(0));
    expect(stats.topAuthors).toEqual([]);
    expect(stats.currentYear).toBe(2026);
  });

  it('hedef ilerlemesini 1 ile sınırlar', () => {
    const books = [
      makeBook({ id: 'b1', title: 'Bir', author: 'A', status: 'read', finishedAt: '2026-01-02T12:00:00.000Z' }),
      makeBook({ id: 'b2', title: 'İki', author: 'B', status: 'read', finishedAt: '2026-01-03T12:00:00.000Z' }),
    ];
    const stats = computeLibraryStats(books, 1, new Date('2026-05-01T12:00:00.000Z'));
    expect(stats.goalProgress).toBe(1);
    expect(stats.finishedThisYear).toBe(2);
  });
});
