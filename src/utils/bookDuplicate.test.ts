import { describe, expect, it } from 'vitest';
import type { BookItem, Bookcase } from '../types/library';
import {
  DuplicateBookError,
  findDuplicateBook,
  formatBookLocation,
  normalizeBookText,
} from './bookDuplicate';

function makeBook(overrides: Partial<BookItem> & Pick<BookItem, 'id' | 'title' | 'author'>): BookItem {
  return {
    kind: 'book',
    id: overrides.id,
    bookcaseId: 'bc-1',
    shelfIndex: 0,
    order: 0,
    title: overrides.title,
    author: overrides.author,
    pages: 200,
    summary: '',
    status: 'want',
    rating: 0,
    notes: '',
    quotes: [],
    spineColor: '#23395B',
    spineAccent: '#C9A45C',
    spineTextColor: '#F7F1E5',
    heightPx: 150,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

const BOOKCASES: Bookcase[] = [
  { id: 'bc-2', name: '2. Kitaplık', order: 1, shelfCount: 4 },
  { id: 'bc-1', name: '1. Kitaplık', order: 0, shelfCount: 4 },
];

const LIBRARY: BookItem[] = [
  makeBook({
    id: 'book-ince',
    title: 'İnce Memed 1',
    author: 'Yaşar Kemal',
    isbn: '9789750807145',
    shelfIndex: 1,
  }),
  makeBook({
    id: 'book-kurk',
    title: 'Kürk Mantolu Madonna',
    author: 'Sabahattin Ali',
    isbn: '9789753638029',
    bookcaseId: 'bc-2',
    shelfIndex: 2,
  }),
];

describe('normalizeBookText', () => {
  it('Türkçe küçük harf ve noktalama temizliği yapar', () => {
    expect(normalizeBookText('  İnce   Memed: 1! ')).toBe('ince memed 1');
    expect(normalizeBookText('Kürk Mantolu Madonna')).toBe('kürk mantolu madonna');
  });
});

describe('findDuplicateBook', () => {
  it('ISBN eşleşmesini tire ve boşluklardan bağımsız bulur', () => {
    expect(
      findDuplicateBook(LIBRARY, {
        title: 'Bambaşka Başlık',
        author: 'Başka Yazar',
        isbn: '978-975-08-0714-5',
      })?.id,
    ).toBe('book-ince');
    expect(
      findDuplicateBook(LIBRARY, {
        title: 'Başka',
        author: 'Başka',
        isbn: '978 975 363 8029',
      })?.id,
    ).toBe('book-kurk');
  });

  it('Türkçe büyük/küçük harf duyarsız başlık ve yazar eşleşmesini bulur', () => {
    expect(
      findDuplicateBook(LIBRARY, {
        title: 'ince memed 1',
        author: 'yaşar kemal',
      })?.id,
    ).toBe('book-ince');
    expect(
      findDuplicateBook(LIBRARY, {
        title: 'kürk mantolu madonna',
        author: 'sabahattin ali',
      })?.id,
    ).toBe('book-kurk');
  });

  it('aynı başlık farklı yazarla mükerrer sayılmaz', () => {
    expect(
      findDuplicateBook(LIBRARY, {
        title: 'İnce Memed 1',
        author: 'Başka Bir Yazar',
      }),
    ).toBeNull();
  });

  it('excludeBookId kendi kaydını düzenlerken eşleşmeyi yok sayar', () => {
    expect(
      findDuplicateBook(
        LIBRARY,
        {
          title: 'İnce Memed 1',
          author: 'Yaşar Kemal',
          isbn: '9789750807145',
        },
        'book-ince',
      ),
    ).toBeNull();

    expect(
      findDuplicateBook(
        LIBRARY,
        {
          title: 'Kürk Mantolu Madonna',
          author: 'Sabahattin Ali',
        },
        'book-ince',
      )?.id,
    ).toBe('book-kurk');
  });
});

describe('formatBookLocation', () => {
  it('kitaplık sırasına göre okunaklı konum üretir', () => {
    expect(formatBookLocation(LIBRARY[0]!, BOOKCASES)).toBe('1. Kitaplık · 2. raf');
    expect(formatBookLocation(LIBRARY[1]!, BOOKCASES)).toBe('2. Kitaplık · 3. raf');
  });
});

describe('DuplicateBookError', () => {
  it('mevcut kitabı taşır ve Türkçe mesaj verir', () => {
    const error = new DuplicateBookError(LIBRARY[0]!);
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('DuplicateBookError');
    expect(error.existingBook).toBe(LIBRARY[0]);
    expect(error.message).toMatch(/zaten var/);
  });
});
