import { describe, expect, it } from 'vitest';
import type { BookItem, DecorItem, ShelfItem } from '../types/library';
import { calculateSpineWidth } from './bookGeometry';
import {
  compactSourceShelfAfterRemoval,
  computeShelfDropPlacement,
  getShelfItemWidth,
  SHELF_BASE_GAP,
  SHELF_SNAP_THRESHOLD,
} from './shelfLayout';

function book(id: string, pages: number, order: number, gapBefore?: number): BookItem {
  return {
    kind: 'book',
    id,
    bookcaseId: 'bc-1',
    shelfIndex: 0,
    order,
    gapBefore,
    title: id,
    author: 'Yazar',
    pages,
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
  };
}

function decor(
  id: string,
  decorType: DecorItem['decorType'],
  order: number,
  gapBefore?: number,
): DecorItem {
  return {
    kind: 'decor',
    id,
    bookcaseId: 'bc-1',
    shelfIndex: 0,
    order,
    gapBefore,
    decorType,
  };
}

function placementMap(layout: ReturnType<typeof computeShelfDropPlacement>) {
  return new Map(layout.map((entry) => [entry.id, entry]));
}

describe('shelfLayout sabitleri ve genişlikleri', () => {
  it('taban boşluk ve yakalama eşiği beklenen değerlerdir', () => {
    expect(SHELF_BASE_GAP).toBe(3);
    expect(SHELF_SNAP_THRESHOLD).toBe(12);
  });

  it('kitap ve tüm dekor türleri için gerçek piksel genişliği döndürür', () => {
    expect(getShelfItemWidth(book('b', 128, 0))).toBe(calculateSpineWidth(128));
    expect(getShelfItemWidth(decor('d', 'cat-stack', 0))).toBe(104);
    expect(getShelfItemWidth(decor('d', 'turkish-tea', 0))).toBe(54);
    expect(getShelfItemWidth(decor('d', 'turntable', 0))).toBe(108);
    expect(getShelfItemWidth(decor('d', 'candle', 0))).toBe(58);
    expect(getShelfItemWidth(decor('d', 'tulip-pot', 0))).toBe(66);
    expect(getShelfItemWidth(decor('d', 'terrarium', 0))).toBe(74);
    expect(getShelfItemWidth(decor('d', 'hourglass', 0))).toBe(50);
    expect(getShelfItemWidth(decor('d', 'lantern-hanging', 0))).toBe(58);
    expect(getShelfItemWidth(decor('d', 'lantern-floor', 0))).toBe(58);
    expect(getShelfItemWidth(decor('d', 'typewriter', 0))).toBe(108);
    expect(getShelfItemWidth(decor('d', 'daisy-vase', 0))).toBe(68);
  });
});

describe('computeShelfDropPlacement', () => {
  it('sol kümedeki öğelerin sağına bırakınca sağ duvara yaslar', () => {
    const left = decor('mum', 'candle', 0);
    const active = decor('kum', 'hourglass', 0);
    const layout = computeShelfDropPlacement({
      targetItems: [left],
      activeItem: active,
      dropLeft: 320 - 50 - 4,
      shelfInnerWidth: 320,
    });

    expect(layout).toEqual([
      { id: 'mum', order: 0, gapBefore: 0 },
      { id: 'kum', order: 1, gapBefore: 320 - 50 - (58 + 3) },
    ]);
    const placed = layout[1]!;
    const leftEdge = 58 + 3 + placed.gapBefore;
    expect(leftEdge + 50).toBe(320);
    expect(placed.gapBefore).toBeGreaterThan(0);
  });

  it('boş rafta orta veya sağa bırakılan konumu gapBefore olarak korur', () => {
    const active = decor('pikap', 'turntable', 0);
    const layout = computeShelfDropPlacement({
      targetItems: [],
      activeItem: active,
      dropLeft: 120,
      shelfInnerWidth: 320,
    });
    expect(layout).toEqual([{ id: 'pikap', order: 0, gapBefore: 120 }]);
  });

  it('aradaki boşluklu iki öğenin arasına eklenir ve sağdakinin yerini korur', () => {
    const left = decor('mum', 'candle', 0);
    const right = decor('kum', 'hourglass', 1, 100);
    const active = decor('lale', 'tulip-pot', 0);
    const beforeRightLeft = 58 + 3 + 100;

    const layout = computeShelfDropPlacement({
      targetItems: [left, right],
      activeItem: active,
      dropLeft: 80,
      shelfInnerWidth: 320,
    });
    const byId = placementMap(layout);

    expect(layout.map((entry) => entry.id)).toEqual(['mum', 'lale', 'kum']);
    expect(byId.get('lale')?.gapBefore).toBe(19);
    expect(byId.get('kum')?.gapBefore).toBe(12);
    const newRightLeft =
      58 + 3 + 19 + 66 + 3 + (byId.get('kum')?.gapBefore ?? 0);
    expect(newRightLeft).toBe(beforeRightLeft);
    expect(layout.map((entry) => entry.order)).toEqual([0, 1, 2]);
  });

  it('sığdırılamayan genişlikte 0..1200 aralığına sıkıştırır', () => {
    const active = decor('pikap', 'turntable', 0);
    const farRight = computeShelfDropPlacement({
      targetItems: [],
      activeItem: active,
      dropLeft: 5000,
      shelfInnerWidth: 320,
    });
    expect(farRight[0]?.gapBefore).toBe(1200);

    const farLeft = computeShelfDropPlacement({
      targetItems: [],
      activeItem: active,
      dropLeft: -40,
      shelfInnerWidth: 320,
    });
    expect(farLeft[0]?.gapBefore).toBe(0);
  });

  it('sol ve sağ kenardan 12 px içindeki bırakmayı kenara yapıştırır', () => {
    const active = decor('mum', 'candle', 0);
    const nearLeft = computeShelfDropPlacement({
      targetItems: [],
      activeItem: active,
      dropLeft: 8,
      shelfInnerWidth: 300,
    });
    expect(nearLeft[0]?.gapBefore).toBe(0);

    const rightWall = 300 - 58;
    const nearRight = computeShelfDropPlacement({
      targetItems: [],
      activeItem: active,
      dropLeft: rightWall - 11,
      shelfInnerWidth: 300,
    });
    expect(nearRight[0]?.gapBefore).toBe(rightWall);

    const outsideThreshold = computeShelfDropPlacement({
      targetItems: [],
      activeItem: active,
      dropLeft: rightWall - 13,
      shelfInnerWidth: 300,
    });
    expect(outsideThreshold[0]?.gapBefore).toBe(rightWall - 13);
  });
});

describe('compactSourceShelfAfterRemoval', () => {
  it('soldaki öğe silinince boşluklu sağ öğeyi aynı yerde tutar', () => {
    const first = decor('mum', 'candle', 0);
    const removed = decor('saat', 'hourglass', 1, 20);
    const right = decor('kum', 'hourglass', 2, 30);
    const removedWidth = getShelfItemWidth(removed);
    const originalRightLeft = 58 + 3 + 20 + removedWidth + 3 + 30;

    const compacted = compactSourceShelfAfterRemoval([first, removed, right], 'saat');
    expect(compacted.map((item) => item.id)).toEqual(['mum', 'kum']);
    expect(compacted.map((item) => item.order)).toEqual([0, 1]);
    expect(compacted[1]?.gapBefore).toBe(30 + removedWidth + 3 + 20);

    const newRightLeft = 58 + 3 + (compacted[1]?.gapBefore ?? 0);
    expect(newRightLeft).toBe(originalRightLeft);
  });

  it('sıkı kümedeki öğe silinince komşuları bitişik bırakır', () => {
    const items: ShelfItem[] = [
      decor('a', 'candle', 0),
      decor('b', 'hourglass', 1),
      decor('c', 'tulip-pot', 2, 0),
    ];
    const compacted = compactSourceShelfAfterRemoval(items, 'b');
    expect(compacted.map((item) => item.id)).toEqual(['a', 'c']);
    expect(compacted.map((item) => item.order)).toEqual([0, 1]);
    expect(compacted[1]?.gapBefore).toBe(0);
  });

  it('sıkı sağ komşu, silinenin öncesindeki boşluğu devralır', () => {
    const items: ShelfItem[] = [
      decor('a', 'candle', 0),
      decor('b', 'hourglass', 1, 24),
      decor('c', 'tulip-pot', 2, 0),
    ];
    const compacted = compactSourceShelfAfterRemoval(items, 'b');
    expect(compacted.map((item) => item.id)).toEqual(['a', 'c']);
    expect(compacted[1]?.gapBefore).toBe(24);
  });
});
