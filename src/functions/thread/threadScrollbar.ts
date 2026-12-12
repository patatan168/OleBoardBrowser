const MIN_SCROLLBAR_THUMB_HEIGHT = 24;
const SCROLLBAR_EDGE_SNAP_DISTANCE = 2;

export type ThreadScrollbarPositionMetrics = {
  centerVisibleIndex?: number;
  contentHeight: number;
  firstVisibleIndex: number;
  lastVisibleIndex: number;
  scrollOffset: number;
  totalCount: number;
  viewportHeight: number;
};

type ThreadScrollbarItemLayout = {
  height: number;
  y: number;
};

type ThreadScrollbarDragDistanceInput = {
  currentPageY: number;
  responderDistance: number;
  startPageY: number | null;
  useResponderDistance: boolean;
};

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/**
 * ドラッグ中に一貫して使う、タッチ開始点からの移動量を返す。
 *
 * @param input 画面座標とPanResponderの移動量。ネイティブでは画面座標を優先する。
 * @returns ツマミへ反映するY方向の移動量。
 */
export function getThreadScrollbarDragDistance(input: ThreadScrollbarDragDistanceInput) {
  "worklet";
  if (!input.useResponderDistance && input.startPageY !== null) {
    return input.currentPageY - input.startPageY;
  }
  return input.responderDistance;
}

/**
 * つまみ位置を移動範囲へ収め、端の狭い範囲だけ先頭・末尾へ吸着させる。
 *
 * @param thumbTop 吸着前のつまみ上端位置。
 * @param maximumTravel つまみ上端が移動できる最大距離。
 * @returns 移動範囲内へ収め、必要なら端へ吸着させた位置。
 */
export function snapThreadScrollbarThumbTop(thumbTop: number, maximumTravel: number): number {
  const normalizedMaximumTravel = Math.max(0, maximumTravel);
  const snapDistance = Math.min(SCROLLBAR_EDGE_SNAP_DISTANCE, normalizedMaximumTravel / 3);
  const clampedTop = clamp(thumbTop, 0, normalizedMaximumTravel);
  if (clampedTop <= snapDistance) return 0;
  if (clampedTop >= normalizedMaximumTravel - snapDistance) return normalizedMaximumTravel;
  return clampedTop;
}

/**
 * 表示領域と本文全体の高さから、スクロール位置に依存しないつまみ高を返す。
 *
 * @param contentHeight 更新用フッターを除いた本文全体の高さ。
 * @param viewportHeight 一覧の表示領域高。
 * @param trackHeight スクロールバートラックの高さ。
 * @returns 操作可能な下限とトラック上限に収めたつまみ高。
 */
export function getThreadScrollbarThumbHeight(contentHeight: number, viewportHeight: number, trackHeight: number) {
  if (trackHeight <= 0) return MIN_SCROLLBAR_THUMB_HEIGHT;
  if (contentHeight <= 0 || viewportHeight <= 0) return MIN_SCROLLBAR_THUMB_HEIGHT;
  if (contentHeight <= viewportHeight + 1) return trackHeight;
  return Math.min(trackHeight, Math.max(MIN_SCROLLBAR_THUMB_HEIGHT, (viewportHeight / contentHeight) * trackHeight));
}

/**
 * 実スクロール位置と可視レス範囲から、つまみ中心に対応するレスindexを返す。
 *
 * @param metrics 本文高、表示領域高、実スクロール位置、可視レス範囲。
 * @returns 0始まりのレスindex。本文がスクロール不能なら0。
 */
export function getThreadScrollbarCurrentIndex(metrics: ThreadScrollbarPositionMetrics): number {
  const maximumIndex = Math.max(0, metrics.totalCount - 1);
  if (maximumIndex === 0) return 0;

  const maximumOffset = Math.max(0, metrics.contentHeight - metrics.viewportHeight);
  if (maximumOffset <= 1) return 0;
  const scrollOffset = clamp(metrics.scrollOffset, 0, maximumOffset);
  if (scrollOffset <= 1) return 0;
  if (scrollOffset >= maximumOffset - 1) return maximumIndex;

  return getVisibleCenterIndex(metrics);
}

/** 端への吸着を含めず、表示領域中央のレス位置を返す。 */
function getVisibleCenterIndex(metrics: ThreadScrollbarPositionMetrics): number {
  const maximumIndex = Math.max(0, metrics.totalCount - 1);
  if (Number.isFinite(metrics.centerVisibleIndex)) {
    return clamp(metrics.centerVisibleIndex ?? 0, 0, maximumIndex);
  }

  const firstIndex = clamp(metrics.firstVisibleIndex, 0, maximumIndex);
  const lastIndex = clamp(Math.max(firstIndex, metrics.lastVisibleIndex), 0, maximumIndex);
  return (firstIndex + lastIndex) / 2;
}

/**
 * 実測したレス中心座標から、表示領域中央に対応する小数indexを返す。
 *
 * @param metrics 実スクロール位置、表示領域高、総レス数。
 * @param getIndexAtOffset 指定offsetを含むレスindexを返す関数。
 * @param getLayout 指定indexの実測レイアウトを返す関数。
 * @returns 表示領域中央に対応する小数index。実測値がなければnull。
 */
export function getThreadScrollbarViewportCenterIndex(
  metrics: Pick<ThreadScrollbarPositionMetrics, "scrollOffset" | "totalCount" | "viewportHeight">,
  getIndexAtOffset: (offset: number) => number,
  getLayout: (index: number) => ThreadScrollbarItemLayout | undefined,
): number | null {
  if (metrics.totalCount <= 0) return null;
  const maximumIndex = Math.max(0, metrics.totalCount - 1);
  const viewportCenterY = Math.max(0, metrics.scrollOffset) + Math.max(0, metrics.viewportHeight) / 2;
  const currentIndex = clamp(Math.trunc(getIndexAtOffset(viewportCenterY)), 0, maximumIndex);
  const currentLayout = getLayout(currentIndex);
  if (!currentLayout) return null;
  const current = { centerY: currentLayout.y + currentLayout.height / 2, index: currentIndex };
  if (viewportCenterY === current.centerY) return current.index;

  const neighborIndex = current.index + (viewportCenterY < current.centerY ? -1 : 1);
  if (neighborIndex < 0 || neighborIndex > maximumIndex) return current.index;
  const neighborLayout = getLayout(neighborIndex);
  if (!neighborLayout) return current.index;
  const neighbor = { centerY: neighborLayout.y + neighborLayout.height / 2, index: neighborIndex };
  const start = neighbor.centerY < current.centerY ? neighbor : current;
  const end = start === current ? neighbor : current;
  const centerDistance = end.centerY - start.centerY;
  if (centerDistance <= 0) return current.index;
  const progress = clamp((viewportCenterY - start.centerY) / centerDistance, 0, 1);
  return start.index + (end.index - start.index) * progress;
}

/**
 * つまみの移動範囲に対する現在位置を返す。
 * 端から半画面以内は残り距離に応じて連続的に端へ寄せ、実測高の微小変化による飛びを防ぐ。
 * 1レスだけの場合はレスindexに幅がないため、本文内の実スクロール割合を使う。
 *
 * @param metrics 本文高、表示領域高、実スクロール位置、可視レス範囲。
 * @returns 先頭を0、末尾を1とするつまみ位置。
 */
export function getThreadScrollbarThumbProgress(metrics: ThreadScrollbarPositionMetrics): number {
  if (metrics.totalCount <= 0) return 0;
  const maximumOffset = Math.max(0, metrics.contentHeight - metrics.viewportHeight);
  if (maximumOffset <= 1) return 0;
  const scrollOffset = clamp(metrics.scrollOffset, 0, maximumOffset);
  if (scrollOffset === 0) return 0;
  if (scrollOffset === maximumOffset) return 1;

  const maximumIndex = Math.max(0, metrics.totalCount - 1);
  if (maximumIndex === 0) return scrollOffset / maximumOffset;
  const centerProgress = getVisibleCenterIndex(metrics) / maximumIndex;
  const edgeDistance = Math.min(Math.max(1, metrics.viewportHeight / 2), maximumOffset / 2);
  if (scrollOffset < edgeDistance) return centerProgress * (scrollOffset / edgeDistance);
  const remainingOffset = maximumOffset - scrollOffset;
  if (remainingOffset < edgeDistance) return 1 - (1 - centerProgress) * (remainingOffset / edgeDistance);
  return centerProgress;
}
