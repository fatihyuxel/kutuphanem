import { describe, expect, it } from 'vitest';
import {
  buildSpinePaletteFromRgb,
  FALLBACK_SPINE_PALETTE,
  SPINE_TEXT_DARK,
  SPINE_TEXT_LIGHT,
} from './coverUtils';

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16) / 255);
  const linear = channels.map((value) =>
    value <= 0.04045 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4),
  );
  return 0.2126 * linear[0]! + 0.7152 * linear[1]! + 0.0722 * linear[2]!;
}

function contrast(first: string, second: string): number {
  const light = Math.max(luminance(first), luminance(second));
  const dark = Math.min(luminance(first), luminance(second));
  return (light + 0.05) / (dark + 0.05);
}

describe('buildSpinePaletteFromRgb', () => {
  it('koyu kapaklarda açık metin rengi seçer', () => {
    const palette = buildSpinePaletteFromRgb([22, 34, 52]);
    expect(palette.spineTextColor).toBe(SPINE_TEXT_LIGHT);
    expect(palette.spineColor).toMatch(/^#[0-9A-F]{6}$/);
    expect(contrast(palette.spineColor, palette.spineTextColor)).toBeGreaterThanOrEqual(4.5);
  });

  it('açık kapaklarda koyu metin rengi seçer', () => {
    const palette = buildSpinePaletteFromRgb([238, 230, 214]);
    expect(palette.spineTextColor).toBe(SPINE_TEXT_DARK);
    expect(contrast(palette.spineColor, palette.spineTextColor)).toBeGreaterThanOrEqual(4.5);
  });

  it('orta tonlarda kontrastı 4.5 seviyesine çıkarır', () => {
    for (const color of [
      [128, 128, 128],
      [150, 110, 80],
      [110, 125, 140],
      [200, 150, 90],
      [70, 90, 80],
    ] as [number, number, number][]) {
      const palette = buildSpinePaletteFromRgb(color);
      expect(palette.spineColor).toMatch(/^#[0-9A-F]{6}$/);
      expect(palette.spineAccent).toMatch(/^#[0-9A-F]{6}$/);
      expect(contrast(palette.spineColor, palette.spineTextColor)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('doygun kapaklarda karşıt tonlu vurgu üretir, nötrde pirinç kullanır', () => {
    const red = buildSpinePaletteFromRgb([150, 40, 40]);
    const green = buildSpinePaletteFromRgb([40, 120, 70]);
    expect(red.spineAccent).not.toBe(green.spineAccent);
    expect(buildSpinePaletteFromRgb([120, 120, 120]).spineAccent).toBe('#D8A25E');
  });

  it('yedek palet geçerli hex değerleri içerir', () => {
    for (const value of Object.values(FALLBACK_SPINE_PALETTE)) {
      expect(value).toMatch(/^#[0-9A-F]{6}$/);
    }
  });
});
