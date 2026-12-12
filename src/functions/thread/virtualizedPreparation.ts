/** 実配置済みの連続帯から、通常スクロールの補充が必要か判断する。 */
import type { VirtualizedRenderRange } from "./virtualizedRenderRange";

/** index順に並ぶマウント範囲を走査し、配置済みセルだけを連続した範囲へまとめる。 */
export function collectLaidOutRenderRanges(
  mounted: readonly VirtualizedRenderRange[],
  indices: ReadonlySet<number>,
): VirtualizedRenderRange[] {
  const ranges: VirtualizedRenderRange[] = [];
  let previous: VirtualizedRenderRange | undefined;
  for (const { start, end } of mounted) {
    for (let index = start; index <= end; index += 1) {
      if (!indices.has(index)) continue;
      if (previous && previous.end + 1 === index) previous.end = index;
      else {
        previous = { start: index, end: index };
        ranges.push(previous);
      }
    }
  }
  return ranges;
}

/** 可視帯の全件が配置済みの場合だけ、隣接する配置済みセルを含む連続帯を返す。 */
export function findContiguousLaidOutRange(
  indices: ReadonlySet<number>,
  visible: VirtualizedRenderRange,
  itemCount: number,
): VirtualizedRenderRange | null {
  if (visible.start < 0 || visible.end < visible.start || visible.end >= itemCount) return null;
  for (let index = visible.start; index <= visible.end; index++) {
    if (!indices.has(index)) return null;
  }
  let { start, end } = visible;
  while (start > 0 && indices.has(start - 1)) start--;
  while (end + 1 < itemCount && indices.has(end + 1)) end++;
  return { start, end };
}

type PreparationInput = {
  laidOutRange: VirtualizedRenderRange | null;
  direction: -1 | 0 | 1;
  logicalOffset: number;
  viewportHeight: number;
  minimumReserve: number;
  minimumOppositeReserve?: number;
  itemCount: number;
  getItemStartOffset: (index: number) => number;
  getItemEndOffset: (index: number) => number;
};

/** 実配置帯の不足だけを補充理由にし、リスト端では存在しないセルを待たない。 */
export function needsVirtualizedPreparation({
  laidOutRange,
  direction,
  logicalOffset,
  viewportHeight,
  minimumReserve,
  minimumOppositeReserve = 0,
  itemCount,
  getItemStartOffset,
  getItemEndOffset,
}: PreparationInput): boolean {
  if (itemCount <= 0 || viewportHeight <= 0) return false;
  if (!laidOutRange) return true;
  const start = getItemStartOffset(laidOutRange.start);
  const end = getItemEndOffset(laidOutRange.end);
  const viewportStart = Math.max(0, logicalOffset);
  const viewportEnd = viewportStart + viewportHeight;
  if (viewportStart < start || (viewportEnd > end && laidOutRange.end < itemCount - 1)) return true;
  const reserve = Math.max(0, minimumReserve);
  const before = laidOutRange.start > 0 ? viewportStart - start : Number.POSITIVE_INFINITY;
  const after = laidOutRange.end < itemCount - 1 ? end - viewportEnd : Number.POSITIVE_INFINITY;
  return (
    before < (direction < 0 ? reserve : minimumOppositeReserve) ||
    after < (direction > 0 ? reserve : minimumOppositeReserve)
  );
}
