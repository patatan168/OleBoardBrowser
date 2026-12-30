/** 保持済みセルを残し、新規セルの生成を可視範囲から順に進める。 */
import { mergeVirtualizedRenderRanges, type VirtualizedRenderRange } from "./virtualizedRenderRange";

/** 通常フリックで反転先として確保する前後の画面数。 */
export const RESPONSE_SCROLL_MOUNT_RESERVE_VIEWPORTS = 1.5;

/** 追加セルが埋める高さと生成負荷を、件数上限と併用する先読み予算。 */
export type MountPreparationBudget = Readonly<{
  height: number;
  cost: number;
  getHeight: (index: number) => number;
  getCost: (index: number) => number;
}>;

/** 本文をtoken化せず、解析済み行数・文字数・メディアから生成コストを概算する。 */
export function estimateResponseMountCost(characters: number, lines: number, hasMedia: boolean) {
  return Math.min(8, 0.5 + Math.max(characters / 960, lines / 16) + (hasMedia ? 1 : 0));
}

/** 見えている長文の先へ抜けられるよう、前後それぞれ最大3件で約1画面分の実セルを確保する。 */
export function getTallResponseMountRange(
  visible: VirtualizedRenderRange,
  heights: readonly number[],
  viewportHeight: number,
) {
  if (
    viewportHeight <= 0 ||
    visible.end < visible.start ||
    ((heights[visible.start] ?? 0) <= viewportHeight && (heights[visible.end] ?? 0) <= viewportHeight)
  ) {
    return visible;
  }
  let { start, end } = visible;
  let reservedHeight = 0;
  while (start > 0 && start > visible.start - 3 && reservedHeight < viewportHeight) {
    start -= 1;
    reservedHeight += heights[start] ?? 0;
  }
  reservedHeight = 0;
  while (end + 1 < heights.length && end < visible.end + 3 && reservedHeight < viewportHeight) {
    end += 1;
    reservedHeight += heights[end] ?? 0;
  }
  return start === visible.start && end === visible.end ? visible : { start, end };
}

/** フリックの向きが変わる前から、前後約1.5画面を片側8件まで配置対象にする。 */
export function getResponseScrollMountRange(
  visible: VirtualizedRenderRange,
  indexAtOffset: (offset: number) => number,
  offset: number,
  viewportHeight: number,
): VirtualizedRenderRange {
  if (viewportHeight <= 0 || visible.end < visible.start) return visible;
  const distance = viewportHeight * RESPONSE_SCROLL_MOUNT_RESERVE_VIEWPORTS;
  const start = Math.max(visible.start - 8, Math.min(visible.start, indexAtOffset(Math.max(0, offset - distance))));
  const end = Math.min(visible.end + 8, Math.max(visible.end, indexAtOffset(offset + viewportHeight + distance)));
  return start === visible.start && end === visible.end ? visible : { start, end };
}

/** 可視セルを指定数だけ即時生成し、残りの可視セル・進行方向の先読み・後方の順に追加する。 */
export function prioritizeMountRanges(
  desired: readonly VirtualizedRenderRange[],
  mounted: readonly VirtualizedRenderRange[],
  visible: VirtualizedRenderRange,
  itemCount: number,
  additionalCount = 0,
  initialVisibleCount = Number.POSITIVE_INFINITY,
  direction: -1 | 0 | 1 = 0,
  budget?: MountPreparationBudget,
): VirtualizedRenderRange[] {
  const selected: { start: number; end: number }[] = [];
  if (additionalCount <= 0 && initialVisibleCount === Number.POSITIVE_INFINITY) {
    // つまみ移動の可視帯と保持帯は区間のまま交差させ、レス1件ずつの生成・統合を省く。
    for (const retained of [...mounted, visible]) {
      for (const range of desired) {
        const start = Math.max(retained.start, range.start);
        const end = Math.min(retained.end, range.end);
        if (start <= end) selected.push({ start, end });
      }
    }
    return mergeVirtualizedRenderRanges(selected, itemCount);
  }
  const pending: number[] = [];
  let newlySelectedVisibleCount = 0;
  const visibleLimit = Math.max(0, Math.floor(initialVisibleCount));
  for (const range of desired) {
    for (let index = range.start; index <= range.end; index += 1) {
      const alreadyMounted = mounted.some((current) => index >= current.start && index <= current.end);
      const visibleItem = index >= visible.start && index <= visible.end;
      const visibleWithinInitialBudget = visibleItem && newlySelectedVisibleCount < visibleLimit;
      if (alreadyMounted || visibleWithinInitialBudget) {
        // 既に配置された連続セルは1区間のまま後段へ渡す。
        const previous = selected[selected.length - 1];
        if (previous && previous.end === index - 1) previous.end = index;
        else selected.push({ start: index, end: index });
        if (visibleItem) newlySelectedVisibleCount += 1;
      } else if (additionalCount > 0) {
        pending.push(index);
      }
    }
  }
  if (pending.length === 0) return mergeVirtualizedRenderRanges(selected, itemCount);
  const distance = (index: number) => Math.max(visible.start - index, index - visible.end, 0);
  const priority = (index: number) => {
    if (index >= visible.start && index <= visible.end) return 0;
    if (direction === 0 || (direction > 0 ? index > visible.end : index < visible.start)) return 1;
    return 2;
  };
  pending.sort((left, right) => priority(left) - priority(right) || distance(left) - distance(right) || left - right);
  let addedHeight = 0;
  let addedCost = 0;
  let addedCount = 0;
  const limit = Math.min(pending.length, Math.floor(additionalCount));
  for (let i = 0; i < limit; i++) {
    const index = pending[i];
    const cost = budget ? Math.max(0.5, budget.getCost(index)) : 0;
    if (budget && addedCount > 0 && (addedHeight >= budget.height || addedCost + cost > budget.cost)) break;
    selected.push({ start: index, end: index });
    addedHeight += budget ? Math.max(1, budget.getHeight(index)) : 0;
    addedCost += cost;
    addedCount += 1;
  }
  return mergeVirtualizedRenderRanges(selected, itemCount);
}
