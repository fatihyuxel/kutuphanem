// Open Library arama, ISBN ve kapak servisleri.
// Saf normalizasyon fonksiyonları ağ bağlantısı olmadan test edilebilir.
import { isValidIsbn, normalizeIsbn } from '../utils/bookGeometry';
import { compressImageToBlob } from '../utils/coverUtils';

const OPEN_LIBRARY_BASE = 'https://openlibrary.org';
const COVERS_BASE = 'https://covers.openlibrary.org';
const SEARCH_FIELDS = 'key,title,author_name,first_publish_year,number_of_pages_median,isbn,cover_i';
const SEARCH_LIMIT = 12;

export interface CoverCandidateInput {
  isbn?: string | null;
  coverId?: number | null;
}

export interface OpenLibrarySearchResult {
  key: string;
  title: string;
  author: string;
  firstPublishYear: number | null;
  pages: number | null;
  /** Doğrulanmış ISBN listesi. ISBN-13 kayıtları önce gelir. */
  isbns: string[];
  coverId: number | null;
  coverUrl: string | null;
}

export interface IsbnLookupResult {
  isbn: string;
  title: string;
  author: string;
  pages: number | null;
  publishedYear: number | null;
  summary: string;
  coverCandidates: string[];
  coverUrl: string | null;
  workKey: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asNonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function asPositiveInt(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const rounded = Math.trunc(value);
  return rounded > 0 ? rounded : null;
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

function createAbortError(): Error {
  const error = new Error('İstek iptal edildi.');
  error.name = 'AbortError';
  return error;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw createAbortError();
}

/**
 * Open Library açıklama alanını düz metne çevirir.
 * Alan bazen metin, bazen { type, value } nesnesi olabilir.
 */
export function extractDescriptionText(description: unknown): string {
  if (typeof description === 'string') {
    return description.replace(/\r\n/g, '\n').trim();
  }
  if (Array.isArray(description)) {
    return description
      .map(extractDescriptionText)
      .filter((part) => part.length > 0)
      .join('\n\n');
  }
  if (isRecord(description)) {
    const value = description.value;
    if (typeof value === 'string') return value.replace(/\r\n/g, '\n').trim();
  }
  return '';
}

/** Kapak URL'lerini tercih sırasına göre üretir. */
export function buildCoverCandidates(input: CoverCandidateInput): string[] {
  const candidates: string[] = [];

  if (typeof input.isbn === 'string') {
    const isbn = normalizeIsbn(input.isbn);
    if (isbn.length === 10 || isbn.length === 13) {
      candidates.push(`${COVERS_BASE}/b/isbn/${encodeURIComponent(isbn)}-L.jpg?default=false`);
    }
  }

  const coverId = asPositiveInt(input.coverId);
  if (coverId !== null) {
    candidates.push(`${COVERS_BASE}/b/id/${coverId}-L.jpg?default=false`);
  }

  return [...new Set(candidates)];
}

/** Arama yanıtındaki tek bir belgeyi güvenli uygulama modeline çevirir. */
export function normalizeSearchDoc(doc: unknown): OpenLibrarySearchResult | null {
  if (!isRecord(doc)) return null;
  const key = asNonEmptyString(doc.key);
  const title = asNonEmptyString(doc.title);
  if (!key || !title) return null;

  let author = '';
  if (Array.isArray(doc.author_name)) {
    const firstAuthor = doc.author_name.find((name): name is string => asNonEmptyString(name) !== null);
    author = firstAuthor ? asNonEmptyString(firstAuthor)! : '';
  }

  const rawIsbns: unknown[] = Array.isArray(doc.isbn) ? doc.isbn : [];
  const validIsbns: string[] = [];
  for (const raw of rawIsbns) {
    if (typeof raw !== 'string') continue;
    const isbn = normalizeIsbn(raw);
    if (isValidIsbn(isbn) && !validIsbns.includes(isbn)) validIsbns.push(isbn);
  }
  validIsbns.sort((left, right) => {
    const leftRank = left.length === 13 ? 0 : 1;
    const rightRank = right.length === 13 ? 0 : 1;
    return leftRank - rightRank;
  });

  const coverId = asPositiveInt(doc.cover_i);
  return {
    key,
    title,
    author,
    firstPublishYear: asPositiveInt(doc.first_publish_year),
    pages: asPositiveInt(doc.number_of_pages_median),
    isbns: validIsbns,
    coverId,
    coverUrl: coverId !== null ? `${COVERS_BASE}/b/id/${coverId}-L.jpg?default=false` : null,
  };
}

async function fetchJson(url: string, signal?: AbortSignal): Promise<unknown | null> {
  throwIfAborted(signal);
  const response = await fetch(url, { signal, headers: { Accept: 'application/json' } });
  if (response.status === 404) return null;
  if (!response.ok) {
    throw new Error(`Open Library isteği başarısız oldu (${response.status}).`);
  }
  return (await response.json()) as unknown;
}

function normalizeWorkKey(workKey: string): string {
  if (workKey.startsWith('http://') || workKey.startsWith('https://')) {
    try {
      return new URL(workKey).pathname;
    } catch {
      return workKey;
    }
  }
  return workKey.startsWith('/') ? workKey : `/${workKey}`;
}

function extractPublishedYear(edition: Record<string, unknown>): number | null {
  const directYear = asPositiveInt(edition.publish_year ?? edition.first_publish_year);
  if (directYear !== null) return directYear;
  const dateCandidates = [edition.publish_date, edition.first_publish_date];
  for (const candidate of dateCandidates) {
    if (typeof candidate !== 'string') continue;
    const match = /\b(1[5-9]\d{2}|20\d{2})\b/.exec(candidate);
    if (match?.[1]) return Number(match[1]);
  }
  return null;
}

function extractCoverId(edition: Record<string, unknown>): number | null {
  if (Array.isArray(edition.covers)) {
    for (const cover of edition.covers) {
      const id = asPositiveInt(cover);
      if (id !== null) return id;
    }
  }
  return asPositiveInt(edition.cover_id);
}

/** Bir eserin açıklama metnini getirir. Açıklama yoksa veya 404 ise boş metin döner. */
export async function fetchWorkSummary(workKey: string, signal?: AbortSignal): Promise<string> {
  const path = normalizeWorkKey(workKey).replace(/\.json$/, '');
  const data = await fetchJson(`${OPEN_LIBRARY_BASE}${path}.json`, signal);
  if (!isRecord(data)) return '';
  return extractDescriptionText(data.description);
}

async function fetchAuthorName(authorKey: string, signal?: AbortSignal): Promise<string> {
  const path = normalizeWorkKey(authorKey).replace(/\.json$/, '');
  const data = await fetchJson(`${OPEN_LIBRARY_BASE}${path}.json`, signal);
  if (!isRecord(data)) return '';
  return asNonEmptyString(data.name) ?? '';
}

/**
 * ISBN ile Open Library baskı kaydını bulur.
 * Eser özeti ve yazar adı aynı anda istenir. Kayıt yoksa null döner.
 */
export async function lookupByIsbn(isbn: string, signal?: AbortSignal): Promise<IsbnLookupResult | null> {
  const normalized = normalizeIsbn(isbn);
  if (!isValidIsbn(normalized)) return null;
  throwIfAborted(signal);

  const edition = await fetchJson(`${OPEN_LIBRARY_BASE}/isbn/${encodeURIComponent(normalized)}.json`, signal);
  if (!isRecord(edition)) return null;

  const title = asNonEmptyString(edition.title) ?? asNonEmptyString(edition.full_title);
  if (!title) return null;

  let workKey: string | null = null;
  if (Array.isArray(edition.works)) {
    for (const work of edition.works) {
      if (!isRecord(work)) continue;
      const key = asNonEmptyString(work.key);
      if (key) {
        workKey = normalizeWorkKey(key);
        break;
      }
    }
  }

  let authorKey: string | null = null;
  let fallbackAuthor = '';
  if (Array.isArray(edition.authors)) {
    for (const author of edition.authors) {
      if (!isRecord(author)) continue;
      const key = asNonEmptyString(author.key);
      const name = asNonEmptyString(author.name);
      if (key && !authorKey) authorKey = normalizeWorkKey(key);
      if (name && !fallbackAuthor) fallbackAuthor = name;
    }
  }
  if (!fallbackAuthor && Array.isArray(edition.author_name)) {
    const firstAuthor = edition.author_name.find((name): name is string => asNonEmptyString(name) !== null);
    fallbackAuthor = firstAuthor ? asNonEmptyString(firstAuthor)! : '';
  }

  const summaryPromise = workKey
    ? fetchWorkSummary(workKey, signal).catch((error: unknown) => {
        if (isAbortError(error)) throw error;
        return '';
      })
    : Promise.resolve('');

  const authorPromise = authorKey
    ? fetchAuthorName(authorKey, signal).catch((error: unknown) => {
        if (isAbortError(error)) throw error;
        return '';
      })
    : Promise.resolve('');

  const [summary, resolvedAuthor] = await Promise.all([summaryPromise, authorPromise]);
  throwIfAborted(signal);

  const coverCandidates = buildCoverCandidates({ isbn: normalized, coverId: extractCoverId(edition) });

  return {
    isbn: normalized,
    title,
    author: resolvedAuthor || fallbackAuthor,
    pages: asPositiveInt(edition.number_of_pages),
    publishedYear: extractPublishedYear(edition),
    summary,
    coverCandidates,
    coverUrl: coverCandidates[0] ?? null,
    workKey,
  };
}

/** Open Library üzerinde kitap arar. Boş sorgu için ağ isteği yapmaz. */
export async function searchBooks(query: string, signal?: AbortSignal): Promise<OpenLibrarySearchResult[]> {
  const cleanQuery = query.trim();
  if (!cleanQuery) return [];
  throwIfAborted(signal);

  const params = new URLSearchParams({
    q: cleanQuery,
    fields: SEARCH_FIELDS,
    limit: String(SEARCH_LIMIT),
  });
  const data = await fetchJson(`${OPEN_LIBRARY_BASE}/search.json?${params.toString()}`, signal);
  if (!isRecord(data) || !Array.isArray(data.docs)) return [];

  const results: OpenLibrarySearchResult[] = [];
  for (const doc of data.docs) {
    const normalized = normalizeSearchDoc(doc);
    if (normalized) results.push(normalized);
    if (results.length >= SEARCH_LIMIT) break;
  }
  return results;
}

/**
 * Aday kapak adreslerini sırayla dener. Geçerli görseli indirir,
 * 420 piksel genişliğe sıkıştırır ve Blob döndürür. Bulamazsa null döner.
 */
export async function fetchCoverBlob(
  urls: string | readonly string[],
  signal?: AbortSignal,
): Promise<Blob | null> {
  const candidates = typeof urls === 'string' ? [urls] : urls;

  for (const rawUrl of candidates) {
    throwIfAborted(signal);
    const url = rawUrl.trim();
    if (!url) continue;

    try {
      const response = await fetch(url, {
        signal,
        mode: 'cors',
        headers: { Accept: 'image/*' },
      });
      if (!response.ok) continue;

      const blob = await response.blob();
      if (blob.size <= 1500 || !blob.type.startsWith('image/')) continue;

      const compressed = await compressImageToBlob(blob);
      throwIfAborted(signal);
      if (compressed.size > 0) return compressed;
    } catch (error) {
      if (isAbortError(error)) throw error;
      // Bu aday başarısız oldu. Sıradaki adayı dene.
    }
  }

  return null;
}
