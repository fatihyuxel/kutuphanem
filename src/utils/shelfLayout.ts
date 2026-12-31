// Raf yerleşimi için saf hesaplamalar. DOM ve IndexedDB gerektirmez.
import type { ShelfItem } from '../types/library';
import { getDecorMeta } from '../components/DecorSvg';
import { calculateSpineWidth } from './bookGeometry';

export const SHELF_BASE_GAP = 3;
export const SHELF_SNAP_THRESHOLD = 12;
export const SHELF_MAX_GAP = 1200;
const CLOSE_TO_ZERO_THRESHOLD = 10;
const TRAILING_SPACE_LIMIT = 240;

export interface ShelfDropPlacement {
  id: string;
  order: number;
  gapBefore: number;
}

export interface ComputeShelfDropPlacementInput {
  /** Hedef raftaki diğer öğeler. Etkin öğe bu listede olmamalı. */
  targetItems: readonly ShelfItem[];
  activeItem: ShelfItem;
  dropLeft: number;
  shelfInnerWidth: number;
  itemWidths?: Readonly<Record<string, number>>;
  baseGap?: number;
}

interface ShelfInterval {
  item: ShelfItem;
  left: number;
  right: number;
  gapBefore: number;
}

function clampGap(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(SHELF_MAX_GAP, Math.max(0, Math.round(value)));
}

function snapCloseToZero(value: number, threshold = CLOSE_TO_ZERO_THRESHOLD): number {
  if (!Number.isFinite(value)) return 0;
  const rounded = Math.round(value);
  return rounded <= threshold ? 0 : rounded;
}

function sanitizeBaseGap(value: number): number {
  return Number.isFinite(value) ? Math.max(0, value) : SHELF_BASE_GAP;
}

function resolveWidth(item: ShelfItem, itemWidths?: Readonly<Record<string, number>>): number {
  const measured = itemWidths?.[item.id];
  if (typeof measured === 'number' && Number.isFinite(measured) && measured > 0) return measured;
  return getShelfItemWidth(item);
}

/** Kitap veya dekor öğesinin rafta kapladığı gerçek piksel genişliği. */
export function getShelfItemWidth(item: ShelfItem): number {
  if (item.kind === 'book') return calculateSpineWidth(item.pages);
  return getDecorMeta(item.decorType).widthPx;
}

function cloneWithLayout(item: ShelfItem, order: number, gapBefore: number): ShelfItem {
  return {
    ...item,
    order,
    gapBefore: clampGap(gapBefore),
  } as ShelfItem;
}

/**
 * Kaynak raftan bir öğeyi çıkarır. Kalan öğeleri 0'dan sıralar.
 * Sağındaki öğe boşlukla park edildiyse konumunu korur. Sıkı küme ise boşluk devralınır.
 */
export function compactSourceShelfAfterRemoval(
  sourceItems: readonly ShelfItem[],
  removedId: string,
  baseGap: number = SHELF_BASE_GAP,
): ShelfItem[] {
  const gap = sanitizeBaseGap(baseGap);
  const ordered = [...sourceItems].sort(
    (left, right) => left.order - right.order || left.id.localeCompare(right.id),
  );
  const removedIndex = ordered.findIndex((item) => item.id === removedId);
  if (removedIndex < 0) {
    return ordered.map((item, index) => cloneWithLayout(item, index, item.gapBefore ?? 0));
  }

  const removed = ordered[removedIndex]!;
  const next = ordered[removedIndex + 1];
  const removedGap = clampGap(removed.gapBefore ?? 0);

  if (next) {
    const nextGap = clampGap(next.gapBefore ?? 0);
    const shiftedGap =
      nextGap > 0
        ? nextGap + getShelfItemWidth(removed) + gap + removedGap
        : removedGap;
    ordered[removedIndex + 1] = cloneWithLayout(next, next.order, shiftedGap);
  }

  return ordered
    .filter((item) => item.id !== removedId)
    .map((item, index) => cloneWithLayout(item, index, item.gapBefore ?? 0));
}

function buildIntervals(
  targetItems: readonly ShelfItem[],
  itemWidths: Readonly<Record<string, number>> | undefined,
  baseGap: number,
): ShelfInterval[] {
  const ordered = [...targetItems].sort(
    (left, right) => left.order - right.order || left.id.localeCompare(right.id),
  );
  const intervals: ShelfInterval[] = [];
  let cursor = 0;

  for (let index = 0; index < ordered.length; index += 1) {
    const item = ordered[index]!;
    const gapBefore = clampGap(item.gapBefore ?? 0);
    const left = (index === 0 ? 0 : cursor + baseGap) + gapBefore;
    const right = left + resolveWidth(item, itemWidths);
    intervals.push({ item, left, right, gapBefore });
    cursor = right;
  }

  return intervals;
}

/**
 * Bırakılan konuma göre raf sırasını ve boşlukları hesaplar.
 * targetItems etkin öğeyi içermemelidir. Aynı rafta taşımada önce kaynağı sıkıştır.
 */
export function computeShelfDropPlacement({
  targetItems,
  activeItem,
  dropLeft,
  shelfInnerWidth,
  itemWidths,
  baseGap = SHELF_BASE_GAP,
}: ComputeShelfDropPlacementInput): ShelfDropPlacement[] {
  const gap = sanitizeBaseGap(baseGap);
  const intervals = buildIntervals(targetItems, itemWidths, gap);
  const activeWidth = resolveWidth(activeItem, itemWidths);
  const innerWidth = Number.isFinite(shelfInnerWidth) ? Math.max(0, shelfInnerWidth) : 0;
  const rawDropLeft = Number.isFinite(dropLeft) ? dropLeft : 0;
  const rightWall = innerWidth - activeWidth;

  let snappedDropLeft = rawDropLeft;
  if (rawDropLeft < SHELF_SNAP_THRESHOLD) {
    snappedDropLeft = 0;
  } else if (rightWall > 0 && Math.abs(rawDropLeft - rightWall) <= SHELF_SNAP_THRESHOLD) {
    snappedDropLeft = rightWall;
  }

  if (intervals.length === 0) {
    return [
      {
        id: activeItem.id,
        order: 0,
        gapBefore: clampGap(snappedDropLeft),
      },
    ];
  }

  const dropCenter = snappedDropLeft + activeWidth / 2;
  let slotIndex = intervals.findIndex(
    (interval) => (interval.left + interval.right) / 2 >= dropCenter,
  );
  if (slotIndex < 0) slotIndex = intervals.length;

  const nextGaps = new Map<string, number>(
    intervals.map((interval) => [interval.item.id, interval.gapBefore]),
  );
  let activeGap = 0;

  if (slotIndex === 0) {
    const first = intervals[0]!;
    activeGap = clampGap(snappedDropLeft);
    const firstGap = first.left - (activeGap + activeWidth + gap);
    nextGaps.set(first.item.id, clampGap(snapCloseToZero(firstGap)));
  } else if (slotIndex >= intervals.length) {
    const last = intervals[slotIndex - 1]!;
    const minLeft = last.right + gap;
    const maxLeft = Math.max(rightWall, minLeft + TRAILING_SPACE_LIMIT);
    const targetLeft = Math.min(maxLeft, Math.max(minLeft, snappedDropLeft));
    activeGap = clampGap(snapCloseToZero(targetLeft - minLeft));
  } else {
    const previous = intervals[slotIndex - 1]!;
    const next = intervals[slotIndex]!;
    const rawActiveGap = snappedDropLeft - (previous.right + gap);
    activeGap = clampGap(snapCloseToZero(rawActiveGap));
    const occupiedUntil =
      previous.right + gap + activeGap + activeWidth + gap;
    const nextGap = next.left - occupiedUntil;
    nextGaps.set(next.item.id, clampGap(snapCloseToZero(nextGap)));
  }

  const orderedIds: string[] = [];
  for (let index = 0; index < slotIndex; index += 1) {
    orderedIds.push(intervals[index]!.item.id);
  }
  orderedIds.push(activeItem.id);
  for (let index = slotIndex; index < intervals.length; index += 1) {
    orderedIds.push(intervals[index]!.item.id);
  }

  return orderedIds.map((id, order) => ({
    id,
    order,
    gapBefore:
      id === activeItem.id ? clampGap(activeGap) : clampGap(nextGaps.get(id) ?? 0),
  }));
}
