// Kitap sırtı ölçüleri ve ISBN doğrulaması için saf yardımcılar.

const MIN_SPINE_WIDTH = 28;
const MAX_SPINE_WIDTH = 54;
const MIN_REFERENCE_PAGES = 80;
const MAX_REFERENCE_PAGES = 1200;

const MIN_BOOK_HEIGHT = 140;
const MAX_BOOK_HEIGHT = 166;

/**
 * Sayfa sayısından dokunmatik kullanım için uygun sırt genişliğini hesaplar.
 * Karekök ölçekleme ince kitapları daha ince gösterir.
 */
export function calculateSpineWidth(pages: number): number {
  const safePages = Number.isFinite(pages) ? Math.max(0, pages) : MIN_REFERENCE_PAGES;
  const clamped = Math.min(MAX_REFERENCE_PAGES, Math.max(MIN_REFERENCE_PAGES, safePages));
  const minRoot = Math.sqrt(MIN_REFERENCE_PAGES);
  const maxRoot = Math.sqrt(MAX_REFERENCE_PAGES);
  const ratio = (Math.sqrt(clamped) - minRoot) / (maxRoot - minRoot);
  return Math.round(MIN_SPINE_WIDTH + ratio * (MAX_SPINE_WIDTH - MIN_SPINE_WIDTH));
}

/** FNV-1a 32 bit hash. Aynı tohum her zaman aynı sonucu verir. */
function hashString(value: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Kitap kimliğinden 140 ile 166 piksel arasında değişen yükseklik üretir. */
export function calculateBookHeight(seed: string): number {
  const span = MAX_BOOK_HEIGHT - MIN_BOOK_HEIGHT + 1;
  return MIN_BOOK_HEIGHT + (hashString(seed) % span);
}

/**
 * ISBN metnini sadeleştirir.
 * Tire ve boşlukları siler. Yalnız rakamları ve sondaki X harfini tutar.
 */
export function normalizeIsbn(raw: string): string {
  const upper = raw.trim().toUpperCase();
  const compact = upper.replace(/[\s-]+/g, '');
  const digits = compact.replace(/[^0-9]/g, '');
  return compact.endsWith('X') ? `${digits}X` : digits;
}

function hasValidIsbn10(value: string): boolean {
  let sum = 0;
  for (let index = 0; index < 10; index += 1) {
    const char = value[index];
    if (char === undefined) return false;
    if (index === 9 && char === 'X') {
      sum += 10 * (10 - index);
      continue;
    }
    if (char < '0' || char > '9') return false;
    sum += Number(char) * (10 - index);
  }
  return sum % 11 === 0;
}

function hasValidIsbn13(value: string): boolean {
  if (!value.startsWith('978') && !value.startsWith('979')) return false;
  let sum = 0;
  for (let index = 0; index < 13; index += 1) {
    const char = value[index];
    if (char === undefined || char < '0' || char > '9') return false;
    sum += Number(char) * (index % 2 === 0 ? 1 : 3);
  }
  return sum % 10 === 0;
}

/** ISBN-10 veya ISBN-13 biçimini ve sağlama toplamını doğrular. */
export function isValidIsbn(raw: string): boolean {
  const isbn = normalizeIsbn(raw);
  if (isbn.length === 10) return hasValidIsbn10(isbn);
  if (isbn.length === 13) return hasValidIsbn13(isbn);
  return false;
}
