// Okuma istatistikleri. Saf hesaplama; DOM veya veritabanı gerektirmez.
import { isBookItem, type ShelfItem } from '../types/library';

export const MONTHS_SHORT_TR = [
  'Oca',
  'Şub',
  'Mar',
  'Nis',
  'May',
  'Haz',
  'Tem',
  'Ağu',
  'Eyl',
  'Eki',
  'Kas',
  'Ara',
] as const;

export interface AuthorCount {
  author: string;
  count: number;
}

export interface LibraryStats {
  totalBooks: number;
  readCount: number;
  readingCount: number;
  wantCount: number;
  totalPagesRead: number;
  averageRating: number;
  ratedCount: number;
  yearlyGoal: number;
  finishedThisYear: number;
  /** 0 ile 1 arasında sıkıştırılmış hedef ilerlemesi. */
  goalProgress: number;
  /** Geçerli yılın 12 ayı için bitirilen kitap sayıları. */
  monthlyCounts: number[];
  topAuthors: AuthorCount[];
  currentYear: number;
}

/** Kitaplıktaki öğelerden canlı okuma istatistikleri üretir. */
export function computeLibraryStats(
  items: readonly ShelfItem[],
  yearlyGoal: number,
  now: Date = new Date(),
): LibraryStats {
  const books = items.filter(isBookItem);
  const currentYear = now.getFullYear();
  const monthlyCounts = new Array<number>(12).fill(0);
  const authorCounts = new Map<string, number>();

  let readCount = 0;
  let readingCount = 0;
  let wantCount = 0;
  let totalPagesRead = 0;
  let ratingSum = 0;
  let ratedCount = 0;
  let finishedThisYear = 0;

  for (const book of books) {
    if (book.status === 'read') {
      readCount += 1;
      totalPagesRead += Math.max(0, book.pages);
    } else if (book.status === 'reading') {
      readingCount += 1;
    } else {
      wantCount += 1;
    }

    if (book.rating > 0) {
      ratingSum += book.rating;
      ratedCount += 1;
    }

    const author = book.author.trim() || 'Bilinmeyen yazar';
    authorCounts.set(author, (authorCounts.get(author) ?? 0) + 1);

    if (book.status === 'read' && book.finishedAt) {
      const finished = new Date(book.finishedAt);
      if (!Number.isNaN(finished.getTime()) && finished.getFullYear() === currentYear) {
        finishedThisYear += 1;
        const month = finished.getMonth();
        monthlyCounts[month] = (monthlyCounts[month] ?? 0) + 1;
      }
    }
  }

  const goal = Math.max(1, Math.round(Number.isFinite(yearlyGoal) ? yearlyGoal : 1));
  const topAuthors = [...authorCounts.entries()]
    .map(([author, count]) => ({ author, count }))
    .sort((left, right) => right.count - left.count || left.author.localeCompare(right.author, 'tr'))
    .slice(0, 5);

  return {
    totalBooks: books.length,
    readCount,
    readingCount,
    wantCount,
    totalPagesRead,
    averageRating: ratedCount > 0 ? Math.round((ratingSum / ratedCount) * 10) / 10 : 0,
    ratedCount,
    yearlyGoal: goal,
    finishedThisYear,
    goalProgress: Math.min(1, finishedThisYear / goal),
    monthlyCounts,
    topAuthors,
    currentYear,
  };
}
