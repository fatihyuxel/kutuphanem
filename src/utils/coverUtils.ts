// Kapak görseli sıkıştırma ve sırt paleti çıkarma yardımcıları.
import { FastAverageColor } from 'fast-average-color';

export interface SpinePalette {
  spineColor: string;
  spineAccent: string;
  spineTextColor: string;
}

export const SPINE_TEXT_LIGHT = '#F7F1E5';
export const SPINE_TEXT_DARK = '#1C1917';

export const FALLBACK_SPINE_PALETTE: SpinePalette = {
  spineColor: '#2A313E',
  spineAccent: '#D8A25E',
  spineTextColor: SPINE_TEXT_LIGHT,
};

const MIN_TEXT_CONTRAST = 4.5;

type Rgb = [number, number, number];

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.decoding = 'async';
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Kapak görseli açılamadı.'));
    image.src = url;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob), type, quality);
    } catch {
      resolve(null);
    }
  });
}

/**
 * Görseli en fazla maxWidth genişliğinde küçültür ve WebP olarak sıkıştırır.
 * WebP kodlaması yoksa JPEG'e düşer. Kalite varsayılanı 0.84'tür.
 */
export async function compressImageToBlob(source: Blob | File, maxWidth = 420, quality = 0.84): Promise<Blob> {
  if (!Number.isFinite(maxWidth) || maxWidth <= 0) {
    throw new Error('En büyük genişlik pozitif olmalı.');
  }
  const safeQuality = clamp(Number.isFinite(quality) ? quality : 0.84, 0.1, 1);
  const objectUrl = URL.createObjectURL(source);

  try {
    const image = await loadImage(objectUrl);
    const naturalWidth = image.naturalWidth || image.width;
    const naturalHeight = image.naturalHeight || image.height;
    if (naturalWidth <= 0 || naturalHeight <= 0) {
      throw new Error('Kapak görseli boyutu okunamadı.');
    }

    const scale = Math.min(1, maxWidth / naturalWidth);
    const width = Math.max(1, Math.round(naturalWidth * scale));
    const height = Math.max(1, Math.round(naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Görsel işleme tuvali açılamadı.');

    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, width, height);

    const webp = await canvasToBlob(canvas, 'image/webp', safeQuality);
    if (webp && webp.size > 0 && webp.type === 'image/webp') return webp;

    const jpeg = await canvasToBlob(canvas, 'image/jpeg', safeQuality);
    if (jpeg && jpeg.size > 0) return jpeg;

    throw new Error('Kapak görseli sıkıştırılamadı.');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function toHexChannel(value: number): string {
  return Math.round(clamp(value, 0, 255)).toString(16).padStart(2, '0').toUpperCase();
}

function rgbToHex([r, g, b]: Rgb): string {
  return `#${toHexChannel(r)}${toHexChannel(g)}${toHexChannel(b)}`;
}

function hexToRgb(hex: string): Rgb {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function channelLuminance(channel: number): number {
  const normalized = clamp(channel, 0, 255) / 255;
  return normalized <= 0.04045 ? normalized / 12.92 : Math.pow((normalized + 0.055) / 1.055, 2.4);
}

function relativeLuminance([r, g, b]: Rgb): number {
  return 0.2126 * channelLuminance(r) + 0.7152 * channelLuminance(g) + 0.0722 * channelLuminance(b);
}

function contrastRatio(first: Rgb, second: Rgb): number {
  const light = Math.max(relativeLuminance(first), relativeLuminance(second));
  const dark = Math.min(relativeLuminance(first), relativeLuminance(second));
  return (light + 0.05) / (dark + 0.05);
}

function mixRgb(from: Rgb, to: Rgb, amount: number): Rgb {
  return [
    from[0] + (to[0] - from[0]) * amount,
    from[1] + (to[1] - from[1]) * amount,
    from[2] + (to[2] - from[2]) * amount,
  ];
}

function pickTextColor(background: Rgb): { hex: string; rgb: Rgb } {
  const light = hexToRgb(SPINE_TEXT_LIGHT);
  const dark = hexToRgb(SPINE_TEXT_DARK);
  return contrastRatio(background, light) >= contrastRatio(background, dark)
    ? { hex: SPINE_TEXT_LIGHT, rgb: light }
    : { hex: SPINE_TEXT_DARK, rgb: dark };
}

function rgbToHsl([r, g, b]: Rgb): [number, number, number] {
  const red = r / 255;
  const green = g / 255;
  const blue = b / 255;
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const lightness = (max + min) / 2;
  const delta = max - min;

  if (delta === 0) return [0, 0, lightness];

  const saturation = delta / (1 - Math.abs(2 * lightness - 1));
  let hue: number;
  if (max === red) {
    hue = ((green - blue) / delta) % 6;
  } else if (max === green) {
    hue = (blue - red) / delta + 2;
  } else {
    hue = (red - green) / delta + 4;
  }
  hue *= 60;
  if (hue < 0) hue += 360;
  return [hue, saturation, lightness];
}

function hslToRgb(hue: number, saturation: number, lightness: number): Rgb {
  const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
  const section = ((hue % 360) + 360) % 360 / 60;
  const secondary = chroma * (1 - Math.abs((section % 2) - 1));
  let red = 0;
  let green = 0;
  let blue = 0;

  if (section < 1) [red, green] = [chroma, secondary];
  else if (section < 2) [red, green] = [secondary, chroma];
  else if (section < 3) [green, blue] = [chroma, secondary];
  else if (section < 4) [green, blue] = [secondary, chroma];
  else if (section < 5) [red, blue] = [secondary, chroma];
  else [red, blue] = [chroma, secondary];

  const match = lightness - chroma / 2;
  return [(red + match) * 255, (green + match) * 255, (blue + match) * 255];
}

function buildAccent(background: Rgb): string {
  const [hue, saturation, lightness] = rgbToHsl(background);
  // Neredeyse nötr kapaklarda karşıt ton gürültü olur. Sıcak pirinç kullan.
  if (saturation < 0.1) return '#D8A25E';

  const accentSaturation = clamp(Math.max(saturation * 0.95, 0.46), 0.46, 0.72);
  const accentLightness = lightness > 0.58 ? 0.46 : 0.64;
  return rgbToHex(hslToRgb((hue + 180) % 360, accentSaturation, accentLightness));
}

/**
 * Ortalama kapak renginden okunaklı bir sırt paleti üretir.
 * Metin rengi WCAG kontrastına göre seçilir. Gerekirse kontrast 4.5'e çıkarılır.
 */
export function buildSpinePaletteFromRgb(input: Rgb): SpinePalette {
  const source: Rgb = [
    clamp(Math.round(input[0]), 0, 255),
    clamp(Math.round(input[1]), 0, 255),
    clamp(Math.round(input[2]), 0, 255),
  ];

  const text = pickTextColor(source);
  let background: Rgb = [...source];
  if (contrastRatio(background, text.rgb) < MIN_TEXT_CONTRAST) {
    const target: Rgb = text.hex === SPINE_TEXT_LIGHT ? [0, 0, 0] : [255, 255, 255];
    for (let step = 1; step <= 32; step += 1) {
      background = mixRgb(source, target, step / 32);
      if (contrastRatio(background, text.rgb) >= MIN_TEXT_CONTRAST) break;
    }
  }

  return {
    spineColor: rgbToHex(background),
    spineAccent: buildAccent(source),
    spineTextColor: text.hex,
  };
}

/**
 * Kapak Blob'undan ortalama renk alır ve sırt paletine çevirir.
 * Geçici nesne URL'si her durumda serbest bırakılır.
 */
export async function extractSpinePaletteFromBlob(blob: Blob): Promise<SpinePalette> {
  const objectUrl = URL.createObjectURL(blob);
  const extractor = new FastAverageColor();
  try {
    const color = await extractor.getColorAsync(objectUrl, {
      algorithm: 'sqrt',
      mode: 'speed',
      defaultColor: [42, 49, 62, 255],
      silent: true,
    });
    const [red, green, blue] = color.value;
    return buildSpinePaletteFromRgb([red, green, blue]);
  } catch {
    return { ...FALLBACK_SPINE_PALETTE };
  } finally {
    extractor.destroy();
    URL.revokeObjectURL(objectUrl);
  }
}
