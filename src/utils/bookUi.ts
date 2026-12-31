// Kitap arayüzü için ortak etiketler, filtre ve palet yardımcıları.
import type { BookItem, BookStatus } from '../types/library';
import { SPINE_TEXT_DARK, SPINE_TEXT_LIGHT } from './coverUtils';

export type ShelfFilter = 'all' | BookStatus | 'rated5';

export const STATUS_LABELS: Record<BookStatus, string> = {
  read: 'Okudum',
  reading: 'Okuyorum',
  want: 'Okuyacağım',
};

export const STATUS_ORDER: readonly BookStatus[] = ['read', 'reading', 'want'];

export const SHELF_FILTERS: ReadonlyArray<{ value: ShelfFilter; label: string }> = [
  { value: 'all', label: 'Tümü' },
  { value: 'read', label: 'Okudum' },
  { value: 'reading', label: 'Okuyorum' },
  { value: 'want', label: 'Okuyacağım' },
  { value: 'rated5', label: '5★' },
];

export const STATUS_BADGE_CLASS: Record<BookStatus, string> = {
  read: 'bg-[#2f5d46] text-[#f7f1e5]',
  reading: 'bg-[#b7813c] text-[#1c1917]',
  want: 'border border-frame-line bg-frame-deep text-ink',
};

export const STATUS_BAR_COLOR: Record<BookStatus, string> = {
  read: '#2f5d46',
  reading: '#b7813c',
  want: '#8a7a66',
};

function lowerTurkish(value: string): string {
  return value.toLocaleLowerCase('tr-TR');
}

/** Kitap, arama metnine ve durum filtresine uyuyor mu? */
export function matchesShelfFilter(book: BookItem, query: string, filter: ShelfFilter): boolean {
  const needle = lowerTurkish(query.trim());
  if (needle.length > 0) {
    const haystack = `${lowerTurkish(book.title)} ${lowerTurkish(book.author)}`;
    if (!haystack.includes(needle)) return false;
  }
  if (filter === 'all') return true;
  if (filter === 'rated5') return book.rating >= 5;
  return book.status === filter;
}

export function isFilteringActive(query: string, filter: ShelfFilter): boolean {
  return query.trim().length > 0 || filter !== 'all';
}

/** "1. Kitaplık — Okuduklarım" adını başlık ve alt başlığa ayırır. */
export function splitBookcaseName(name: string): { title: string; subtitle: string } {
  const parts = name.split(/\s+[—–]\s+/);
  const title = (parts[0] ?? name).trim();
  const subtitle = parts.length > 1 ? parts.slice(1).join(' — ').trim() : '';
  return { title, subtitle };
}

export interface ClothSwatch {
  name: string;
  color: string;
  accent: string;
  text: string;
}

/** Sırt rengi seçici için sekiz klasik kumaş tonu. */
export const CLOTH_SWATCHES: readonly ClothSwatch[] = [
  { name: 'Bordo', color: '#7A2E2E', accent: '#D6A756', text: '#F7F1E5' },
  { name: 'Gece mavisi', color: '#23395B', accent: '#C9A45C', text: '#F7F1E5' },
  { name: 'Orman yeşili', color: '#2F5D46', accent: '#D9B36C', text: '#F7F1E5' },
  { name: 'Kehribar', color: '#B7813C', accent: '#3A2A1E', text: '#1C1917' },
  { name: 'Erik', color: '#6E2F3F', accent: '#D8B37A', text: '#F7F1E5' },
  { name: 'Adaçayı', color: '#4C5A52', accent: '#E0C28A', text: '#F7F1E5' },
  { name: 'Krem', color: '#E8DCC5', accent: '#8B3A3A', text: '#2B2118' },
  { name: 'Antrasit', color: '#3B4654', accent: '#D65A4A', text: '#F7F1E5' },
];

export function normalizeHexColor(value: string): string | null {
  const clean = value.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(clean)) return clean.toUpperCase();
  if (/^#[0-9a-fA-F]{3}$/.test(clean)) {
    const [r, g, b] = [clean[1]!, clean[2]!, clean[3]!];
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return null;
}

function relativeLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  const channels = [0, 2, 4].map((start) => parseInt(clean.slice(start, start + 2), 16) / 255);
  const [r, g, b] = channels.map((channel) =>
    channel <= 0.04045 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4),
  ) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Seçilen kumaş renginden okunaklı sırt paleti üretir. */
export function paletteForCloth(hex: string): { spineColor: string; spineAccent: string; spineTextColor: string } {
  const color = normalizeHexColor(hex) ?? '#2A313E';
  const known = CLOTH_SWATCHES.find((swatch) => swatch.color.toUpperCase() === color);
  if (known) {
    return { spineColor: known.color, spineAccent: known.accent, spineTextColor: known.text };
  }
  const luminance = relativeLuminance(color);
  return {
    spineColor: color,
    spineAccent: '#D8A25E',
    spineTextColor: luminance > 0.45 ? SPINE_TEXT_DARK : SPINE_TEXT_LIGHT,
  };
}

export function formatRating(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1).replace('.', ',');
}

export function formatDateTr(iso?: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' }).format(date);
}

/** ISO tarih metnini input type="date" için YYYY-MM-DD değerine çevirir. */
export function toDateInputValue(iso?: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso.slice(0, 10);
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

/** input type="date" değerini ISO 8601 tarih metnine çevirir. */
export function fromDateInputValue(value: string): string | undefined {
  if (!value) return undefined;
  const date = new Date(`${value}T12:00:00`);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

export function clampRating(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(5, Math.max(0, Math.round(value * 2) / 2));
}
