// Kütüphanedeki mükerrer kitapları bulmak için saf yardımcılar.
import type { Bookcase, BookItem } from '../types/library';
import { normalizeIsbn } from './bookGeometry';

export interface BookDuplicateCandidate {
  title: string;
  author: string;
  isbn?: string;
}

/** Başlık ve yazar karşılaştırması için metni sade ve Türkçe küçük harfe çevirir. */
export function normalizeBookText(value: string): string {
  return value
    .normalize('NFC')
    .toLocaleLowerCase('tr-TR')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** Önce ISBN'ye, sonra başlık ve yazar çiftine göre mevcut kitabı bulur. */
export function findDuplicateBook(
  books: readonly BookItem[],
  candidate: BookDuplicateCandidate,
  excludeBookId?: string,
): BookItem | null {
  const candidateIsbn = normalizeIsbn(candidate.isbn ?? '');
  const candidateTitle = normalizeBookText(candidate.title);
  const candidateAuthor = normalizeBookText(candidate.author);
  const eligible = books.filter(
    (book) => book.kind === 'book' && (!excludeBookId || book.id !== excludeBookId),
  );

  if (candidateIsbn.length > 0) {
    const isbnMatch = eligible.find(
      (book) => normalizeIsbn(book.isbn ?? '') === candidateIsbn,
    );
    if (isbnMatch) return isbnMatch;
  }

  if (candidateTitle.length > 0 && candidateAuthor.length > 0) {
    const titleAuthorMatch = eligible.find(
      (book) =>
        normalizeBookText(book.title) === candidateTitle &&
        normalizeBookText(book.author) === candidateAuthor,
    );
    if (titleAuthorMatch) return titleAuthorMatch;
  }

  return null;
}

/** Kitabın rafını "1. Kitaplık · 2. raf" biçiminde yazar. */
export function formatBookLocation(book: BookItem, bookcases: readonly Bookcase[]): string {
  const ordered = [...bookcases].sort(
    (left, right) => left.order - right.order || left.id.localeCompare(right.id),
  );
  const bookcaseIndex = ordered.findIndex((bookcase) => bookcase.id === book.bookcaseId);
  const bookcaseLabel =
    bookcaseIndex >= 0 ? `${bookcaseIndex + 1}. Kitaplık` : book.bookcaseId;
  return `${bookcaseLabel} · ${book.shelfIndex + 1}. raf`;
}

/** Mükerrer kitap ekleme veya düzenleme denemesinde veritabanı katmanının hatası. */
export class DuplicateBookError extends Error {
  readonly existingBook: BookItem;

  constructor(existingBook: BookItem) {
    super(
      `Bu kitap kütüphanende zaten var: ${existingBook.title} — ${existingBook.author}.`,
    );
    this.name = 'DuplicateBookError';
    this.existingBook = existingBook;
  }
}
