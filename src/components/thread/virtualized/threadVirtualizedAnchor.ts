import { clampVirtualizedOffsetWithinItem } from "@/functions/thread/virtualizedRenderRange";
import type { ThreadVirtualizedListAnchorRequest } from "../ThreadVirtualizedList.types";
import type { HeightIndex } from "./threadVirtualizedHeightIndex";

type ResolvedAnchorRequest = {
  index: number;
  offset: number;
  targetLayoutReady: boolean;
};

/**
 * 現在モデル上で、要求された項目内位置または予備offsetを解決する。
 *
 * @param model 現在の可変高モデル。
 * @param request 復元対象の項目キーと項目内位置。
 * @returns 現在モデル上のindex、絶対offset、および実測状態。
 */
export function resolveThreadVirtualizedAnchorRequest<T>(
  model: HeightIndex<T>,
  request: ThreadVirtualizedListAnchorRequest,
): ResolvedAnchorRequest {
  const fallbackOffset = Number.isFinite(request.fallbackOffset) ? Math.max(0, request.fallbackOffset) : 0;
  if (request.itemKey === null) return { index: -1, offset: fallbackOffset, targetLayoutReady: true };
  const index = model.indexForItemKey(request.itemKey);
  if (index < 0) return { index: -1, offset: fallbackOffset, targetLayoutReady: true };
  const itemHeight = model.heights[index] ?? 1;
  const requestedOffsetWithinItem = Number.isFinite(request.offsetWithinItem) ? request.offsetWithinItem : 0;
  const offsetWithinItem = clampVirtualizedOffsetWithinItem(requestedOffsetWithinItem, itemHeight, itemHeight);
  return {
    index,
    offset: model.offsetForIndex(index) + offsetWithinItem,
    targetLayoutReady: model.isRangeMeasured(index, index),
  };
}
