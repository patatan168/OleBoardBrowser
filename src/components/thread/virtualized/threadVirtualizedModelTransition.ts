/** レス一覧の高さモデルを組み替え、残っている表示アンカーを新しい座標へ移す。 */
import { clampVirtualizedOffsetWithinItem } from "@/functions/thread/virtualizedRenderRange";
import type { ThreadVirtualizedListProps } from "../ThreadVirtualizedList.types";
import {
  type ReadBoundaryAnchor,
  type RefreshViewportAnchor,
  resolveReadBoundaryTransitionOffset,
  resolveRefreshViewportOffset,
} from "../visibleReadBoundary";
import { HeightIndex } from "./threadVirtualizedHeightIndex";

type ModelInputs<T> = Pick<
  ThreadVirtualizedListProps<T>,
  | "data"
  | "getItemFixedHeightAdjustment"
  | "getItemLayoutCacheKey"
  | "initialEstimatedItemHeights"
  | "itemLayoutCacheKeys"
  | "keyExtractor"
> &
  Required<Pick<ThreadVirtualizedListProps<T>, "estimatedItemHeight">> & {
    captureInitialHeights?: boolean;
    previousModel: HeightIndex<T> | null;
    logicalOffset: number;
    preserveMeasuredAnchor: boolean;
    switchingMode: boolean;
    previousReadBoundaryAnchor?: ReadBoundaryAnchor;
    readBoundaryAnchor?: ReadBoundaryAnchor;
    refreshViewportAnchor: RefreshViewportAnchor | null;
    viewportHeight: number;
  };

/**
 * 現在のデータと高さ列から次のモデルを作り、同じ項目が残るときは表示位置を引き継ぐ。
 * @param inputs 新データ・初期高さ・前モデル・表示位置と、表示中の実測高を維持するかの設定。
 * @returns 高さモデル、初期高の写し、移し替えたアンカー座標、モデル構築時間。
 */
export function createThreadVirtualizedModelTransition<T>({
  data,
  captureInitialHeights = true,
  estimatedItemHeight,
  getItemFixedHeightAdjustment,
  getItemLayoutCacheKey,
  initialEstimatedItemHeights,
  itemLayoutCacheKeys,
  keyExtractor,
  logicalOffset,
  preserveMeasuredAnchor,
  switchingMode,
  previousModel,
  previousReadBoundaryAnchor,
  readBoundaryAnchor,
  refreshViewportAnchor,
  viewportHeight,
}: ModelInputs<T>) {
  const previousAnchorIndex = previousModel?.indexAtOffset(logicalOffset + 1) ?? -1;
  const anchorKey = previousModel?.getItemKey(previousAnchorIndex);
  const startedAt = performance.now();
  const model = new HeightIndex(
    data,
    getItemLayoutCacheKey,
    estimatedItemHeight,
    keyExtractor,
    previousModel ?? undefined,
    itemLayoutCacheKeys?.length === data.length
      ? {
          cacheKeys: itemLayoutCacheKeys,
          heights: initialEstimatedItemHeights?.length === data.length ? initialEstimatedItemHeights : undefined,
        }
      : undefined,
    getItemFixedHeightAdjustment,
    // 表示中の本文は、別世代の高さキャッシュへ切り替える前に現在の実測高を保つ。
    preserveMeasuredAnchor ? anchorKey : undefined,
  );
  const buildDurationMs = performance.now() - startedAt;
  const initialHeights = captureInitialHeights ? [...model.heights] : undefined;
  let anchorOffset: number | null = null;
  if (previousModel && anchorKey !== undefined) {
    const nextAnchorIndex = model.indexForItemKey(anchorKey);
    if (nextAnchorIndex >= 0) {
      const offsetWithinAnchor = clampVirtualizedOffsetWithinItem(
        logicalOffset - previousModel.offsetForIndex(previousAnchorIndex),
        previousModel.heights[previousAnchorIndex] ?? 1,
        model.heights[nextAnchorIndex] ?? 1,
      );
      anchorOffset = model.offsetForIndex(nextAnchorIndex) + offsetWithinAnchor;
    }
  }
  if (switchingMode && viewportHeight > 0) {
    // 表示順や折り返しが変わっても、引っ張り更新の余白を閲覧位置に含めない。
    const responseEnd = Math.max(0, model.totalHeight - viewportHeight);
    anchorOffset = Math.min(anchorOffset ?? logicalOffset, responseEnd);
  }
  const refreshOffset = resolveRefreshViewportOffset(model, readBoundaryAnchor, refreshViewportAnchor, viewportHeight);
  const readBoundaryOffset =
    refreshOffset === null
      ? resolveReadBoundaryTransitionOffset(
          previousModel,
          model,
          previousReadBoundaryAnchor,
          readBoundaryAnchor,
          logicalOffset,
          viewportHeight,
        )
      : null;
  return {
    anchorOffset: refreshOffset ?? readBoundaryOffset ?? anchorOffset,
    buildDurationMs,
    initialHeights,
    model,
    readBoundaryOffset,
    refreshOffset,
  };
}
