/** 曲げ操作の軌道を追跡し、縦スクロール中も新しい右折から方向を判定する。 */

export type EdgeNavigationGesturePhase = "left" | "right" | "up" | "down" | null;
export const EDGE_NAVIGATION_HORIZONTAL_DISTANCE = 24;
export const EDGE_NAVIGATION_CORNER_VERTICAL_TOLERANCE = 18;
export const EDGE_NAVIGATION_VERTICAL_RATIO = 1.25;

export type EdgeNavigationTurnPhase = "up" | "down";

/** 右折待ちの基準点、または成立した曲がり角と移動方向。 */
export type EdgeNavigationPath = Readonly<{
  originX: number;
  originY: number;
  phase: "seeking" | "right" | EdgeNavigationTurnPhase;
}>;

/** 指を置いた位置から、右方向の第一軌道の追跡を始める。 */
export function createEdgeNavigationPath(x: number, y: number): EdgeNavigationPath {
  "worklet";
  return { originX: x, originY: y, phase: "seeking" };
}

/**
 * 右移動後の軌道が、設定距離と方向優位性を満たす明示的な上下曲げか判定する。
 * @param dx 開始位置からの水平方向移動量。
 * @param dy 開始位置からの垂直方向移動量。
 * @param verticalDistance 上下方向の成立距離。
 * @param rightCornerReached 先に右方向の第一軌道が成立しているか。
 * @returns 成立した移動先。通常の横送りや縦スクロールならnull。
 */
export function getEdgeNavigationTurnPhase(
  dx: number,
  dy: number,
  verticalDistance: number,
  rightCornerReached: boolean,
): EdgeNavigationTurnPhase | null {
  "worklet";
  if (!rightCornerReached || dx < EDGE_NAVIGATION_HORIZONTAL_DISTANCE) return null;
  const horizontalDrift = Math.abs(dx - EDGE_NAVIGATION_HORIZONTAL_DISTANCE);
  if (Math.abs(dy) < verticalDistance || Math.abs(dy) < horizontalDrift * EDGE_NAVIGATION_VERTICAL_RATIO) {
    return null;
  }
  return dy < 0 ? "up" : "down";
}

/**
 * 縦移動中は基準点を更新し、右折後の上下移動だけで先頭・末尾を判定する。
 * @param path 前回までに認識した軌道。
 * @param x 現在の画面上の水平位置。
 * @param y 現在の画面上の垂直位置。
 * @param verticalDistance 曲がり角から必要な上下移動量。
 * @returns 新しい基準点と、成立済みの方向を保持した軌道。
 */
export function advanceEdgeNavigationPath(
  path: EdgeNavigationPath,
  x: number,
  y: number,
  verticalDistance: number,
): EdgeNavigationPath {
  "worklet";
  const dx = x - path.originX;
  const dy = y - path.originY;
  if (path.phase === "seeking") {
    if (Math.abs(dy) > EDGE_NAVIGATION_CORNER_VERTICAL_TOLERANCE || dx < 0) return createEdgeNavigationPath(x, y);
    if (dx >= EDGE_NAVIGATION_HORIZONTAL_DISTANCE)
      // 通知時の超過分を基準へ含めると、設定距離を満たす小さな横戻りまで拒否してしまう。
      return { originX: path.originX + EDGE_NAVIGATION_HORIZONTAL_DISTANCE, originY: y, phase: "right" };
    return path;
  }
  const turn = getEdgeNavigationTurnPhase(EDGE_NAVIGATION_HORIZONTAL_DISTANCE + dx, dy, verticalDistance, true);
  return turn && turn !== path.phase ? { ...path, phase: turn } : path;
}
