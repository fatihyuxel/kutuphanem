import { describe, expect, it } from 'vitest';
import {
  calculateBookHeight,
  calculateSpineWidth,
  isValidIsbn,
  normalizeIsbn,
} from './bookGeometry';

describe('calculateSpineWidth', () => {
  it('küçük ve büyük sayfa sayılarını 28 ile 54 piksel arasında sınırlar', () => {
    expect(calculateSpineWidth(10)).toBe(28);
    expect(calculateSpineWidth(80)).toBe(28);
    expect(calculateSpineWidth(1200)).toBe(54);
    expect(calculateSpineWidth(5000)).toBe(54);
    expect(calculateSpineWidth(Number.NaN)).toBe(28);
  });

  it('sayfa sayısı arttıkça genişliği tekdüze artırır', () => {
    const widths = [80, 150, 300, 500, 800, 1000, 1200].map(calculateSpineWidth);
    for (let index = 1; index < widths.length; index += 1) {
      expect(widths[index]!).toBeGreaterThanOrEqual(widths[index - 1]!);
    }
    expect(calculateSpineWidth(432)).toBeGreaterThan(28);
    expect(calculateSpineWidth(432)).toBeLessThan(54);
  });
});

describe('calculateBookHeight', () => {
  it('aynı tohum için her zaman aynı yüksekliği verir', () => {
    expect(calculateBookHeight('book-nutuk')).toBe(calculateBookHeight('book-nutuk'));
    expect(calculateBookHeight('book-1984')).toBe(calculateBookHeight('book-1984'));
  });

  it('yüksekliği 140 ile 166 piksel aralığında tutar', () => {
    for (let index = 0; index < 200; index += 1) {
      const height = calculateBookHeight(`kitap-${index}`);
      expect(height).toBeGreaterThanOrEqual(140);
      expect(height).toBeLessThanOrEqual(166);
      expect(Number.isInteger(height)).toBe(true);
    }
  });

  it('farklı tohumlar için farklı yükseklikler üretir', () => {
    const heights = new Set(['book-nutuk', 'book-1984', 'book-sefiller', 'book-donusum'].map(calculateBookHeight));
    expect(heights.size).toBeGreaterThan(1);
  });
});

describe('normalizeIsbn', () => {
  it('tire, boşluk ve küçük x harfini temizler', () => {
    expect(normalizeIsbn('978-975-080-714-5')).toBe('9789750807145');
    expect(normalizeIsbn(' 0-8044-2957-x ')).toBe('080442957X');
    expect(normalizeIsbn('978 975 363 802 9')).toBe('9789753638029');
  });

  it('sondaki X dışındaki harfleri atar', () => {
    expect(normalizeIsbn('ISBN 978-975-071-853-3')).toBe('9789750718533');
    expect(normalizeIsbn('X123456789')).toBe('123456789');
    expect(normalizeIsbn('')).toBe('');
  });
});

describe('isValidIsbn', () => {
  it('geçerli ISBN-10 ve ISBN-13 değerlerini kabul eder', () => {
    expect(isValidIsbn('9789750807145')).toBe(true);
    expect(isValidIsbn('978-975-363-802-9')).toBe(true);
    expect(isValidIsbn('0306406152')).toBe(true);
    expect(isValidIsbn('0-8044-2957-X')).toBe(true);
  });

  it('hatalı sağlama toplamını ve yanlış uzunluğu reddeder', () => {
    expect(isValidIsbn('9789750807146')).toBe(false);
    expect(isValidIsbn('978975080714')).toBe(false);
    expect(isValidIsbn('0306406153')).toBe(false);
    expect(isValidIsbn('1234567890123')).toBe(false);
    expect(isValidIsbn('')).toBe(false);
  });
});
