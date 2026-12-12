/** 表示中の既読線を、更新で高さが変わるレス群の補正基準として解決する。 */
export type ReadBoundaryAnchor = Readonly<{ itemKey: string; edge: "start" | "end"; height: number }>;

/** 通知を生成した既読線が現在の表示位置と一致するか照合する。 */
export function matchesReadBoundary(a: ReadBoundaryAnchor | undefined, b: ReadBoundaryAnchor | undefined): boolean {
  return a !== undefined && b !== undefined && a.itemKey === b.itemKey && a.edge === b.edge;
}

/** 現在表示している線の実測高を、次回の描画でも優先する。 */
export function resolveReadBoundaryMeasurement(
  marker: ReadBoundaryAnchor | undefined,
  measured: ReadBoundaryAnchor | undefined,
): ReadBoundaryAnchor | undefined {
  return matchesReadBoundary(marker, measured) ? measured : marker;
}

type HeightModel = {
  heights: readonly number[];
  indexForItemKey: (key: string) => number;
  offsetForIndex: (index: number) => number;
};

/** 一覧内で既読線が付く項目と、その上辺の座標を得る。 */
function resolveReadBoundaryPosition(model: HeightModel, anchor: ReadBoundaryAnchor | undefined) {
  if (!anchor) return null;
  const index = model.indexForItemKey(anchor.itemKey);
  if (index < 0) return null;
  const includeItem = anchor.edge === "end";
  const offset = model.offsetForIndex(index) + (includeItem ? (model.heights[index] ?? 0) - anchor.height : 0);
  return { index, offset, includeItem };
}

/** 既読線が一部でも画面に重なる場合は、線の上辺を位置補正の基準にする。 */
export function resolveVisibleReadBoundary(
  model: HeightModel,
  anchor: ReadBoundaryAnchor | undefined,
  offset: number,
  viewportHeight: number,
) {
  if (!anchor || viewportHeight <= 0) return null;
  const position = resolveReadBoundaryPosition(model, anchor);
  if (!position || position.offset + anchor.height <= offset || position.offset >= offset + viewportHeight) return null;
  return position;
}

type KeyedHeightModel = HeightModel & {
  getItemKey: (index: number) => string | undefined;
};

/** 高さモデルの切替時に、同じ既読境界の画面内位置を新しいモデルへ引き継ぐ。 */
export function resolveReadBoundaryTransitionOffset(
  previousModel: KeyedHeightModel | null,
  nextModel: KeyedHeightModel,
  previousMarker: ReadBoundaryAnchor | undefined,
  nextMarker: ReadBoundaryAnchor | undefined,
  offset: number,
  viewportHeight: number,
): number | null {
  if (!previousModel || !nextMarker) return null;
  const previous = resolveVisibleReadBoundary(previousModel, previousMarker, offset, viewportHeight);
  const next = resolveReadBoundaryPosition(nextModel, nextMarker);
  if (!previous || !next) return null;
  // 旧末尾の後ろから新着の先頭へ線を付け替えても、同じ既読レスの直後なら同じ境界。
  if (!matchesReadBoundary(previousMarker, nextMarker)) {
    const previousReadKey = previousModel.getItemKey(previous.index - (previous.includeItem ? 0 : 1));
    const nextReadKey = nextModel.getItemKey(next.index - (next.includeItem ? 0 : 1));
    if (previousReadKey === undefined || previousReadKey !== nextReadKey) return null;
  }
  return Math.max(0, offset + next.offset - previous.offset);
}

type RefreshHeightModel = KeyedHeightModel & {
  totalHeight: number;
  indexAtOffset: (offset: number) => number;
};

/** 更新時に画面下端に重なっていたレスと、そのレスの末端から下端までの距離。 */
export type RefreshViewportAnchor = Readonly<{
  itemKey: string;
  distanceFromEnd: number;
  includeFollowingMarker: boolean;
}>;

/** レス末端の座標を取得し、旧末尾のすぐ下に移動する既読線も引き継ぐ。 */
function getRefreshAnchorEnd(
  model: RefreshHeightModel,
  marker: ReadBoundaryAnchor | undefined,
  index: number,
  includeFollowingMarker: boolean,
): number {
  const end = model.offsetForIndex(index) + (model.heights[index] ?? 0);
  if (!marker) return end;
  if (includeFollowingMarker && marker.edge === "start" && marker.itemKey === model.getItemKey(index + 1)) {
    return end + marker.height;
  }
  if (!includeFollowingMarker && marker.edge === "end" && marker.itemKey === model.getItemKey(index)) {
    return end - marker.height;
  }
  return end;
}

/** 更新前の画面下端を、一覧が組み替わっても追跡できるレスの座標に変換する。 */
export function captureRefreshViewportAnchor(
  model: RefreshHeightModel,
  marker: ReadBoundaryAnchor | undefined,
  offset: number,
  viewportHeight: number,
): RefreshViewportAnchor | null {
  if (viewportHeight <= 0 || model.totalHeight < viewportHeight) return null;
  const viewportEnd = Math.min(model.totalHeight, Math.max(0, offset) + viewportHeight);
  let index = model.indexAtOffset(Math.max(0, viewportEnd - 0.01));
  let includeFollowingMarker = viewportEnd >= model.totalHeight - 1;
  if (marker) {
    const markerIndex = model.indexForItemKey(marker.itemKey);
    if (markerIndex >= 0 && (marker.edge === "end" || markerIndex > 0)) {
      const markerTop =
        model.offsetForIndex(markerIndex) +
        (marker.edge === "end" ? (model.heights[markerIndex] ?? 0) - marker.height : 0);
      if (viewportEnd >= markerTop && viewportEnd <= markerTop + marker.height + 1) {
        // 既読線にかかる下端は、線を挟む未読レスの高さに依存せず、線の下辺を基準にする。
        index = marker.edge === "start" ? markerIndex - 1 : markerIndex;
        includeFollowingMarker = true;
      }
    }
  }
  const itemKey = model.getItemKey(index);
  if (itemKey === undefined) return null;
  return {
    itemKey,
    distanceFromEnd: getRefreshAnchorEnd(model, marker, index, includeFollowingMarker) - viewportEnd,
    includeFollowingMarker,
  };
}

/** モデルの組み替えや実測高の変更を、画面下端を維持できるスクロール座標へ変換する。 */
export function resolveRefreshViewportOffset(
  model: RefreshHeightModel,
  marker: ReadBoundaryAnchor | undefined,
  anchor: RefreshViewportAnchor | null,
  viewportHeight: number,
): number | null {
  if (!anchor) return null;
  const index = model.indexForItemKey(anchor.itemKey);
  if (index < 0) return null;
  const start = model.offsetForIndex(index);
  const end = Math.max(start, getRefreshAnchorEnd(model, marker, index, anchor.includeFollowingMarker));
  // 縮んだレスから消えた範囲を指していた場合は、基準レス内で最も近い位置へ収める。
  const viewportEnd = Math.max(start, Math.min(end - anchor.distanceFromEnd, end, model.totalHeight));
  return Math.max(0, viewportEnd - viewportHeight);
}
