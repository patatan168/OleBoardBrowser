/** 履歴スワイプの方向を確定し、スクロールや曲げ操作の軌道を除外する。 */

import type { HistorySwipeMapping } from "@/functions/settings/historySwipe";
import {
  advanceEdgeNavigationPath,
  createEdgeNavigationPath,
  type EdgeNavigationPath,
} from "@/functions/thread/edgeNavigationGesture";

export const HISTORY_SWIPE_START_DISTANCE = 8;
const START_HORIZONTAL_RATIO = 1.25;
const MAX_UNDECIDED_VERTICAL_DISTANCE = 16;
const VERTICAL_DRIFT_RATIO = 0.65;
const VERTICAL_JITTER_TOLERANCE = 12;

type Direction = keyof HistorySwipeMapping;

type HistorySwipePath = Readonly<{
  x: number;
  y: number;
  minY: number;
  maxY: number;
  direction: Direction | null;
  bend: EdgeNavigationPath | null;
}>;

/** タッチの開始点を保持し、曲げ操作が有効な画面では同じ座標列を追跡する。 */
export function createHistorySwipePath(x: number, y: number, bendDistance?: number): HistorySwipePath {
  "worklet";
  return {
    x,
    y,
    minY: y,
    maxY: y,
    direction: null,
    bend: bendDistance === undefined ? null : createEdgeNavigationPath(x, y),
  };
}

/**
 * 最初の小さな横移動で左右を固定する。縦が先行した場合や途中で上下に外れた場合は候補を破棄する。
 * @returns 更新後の軌道。履歴操作として続けられない場合はnull。
 */
export function advanceHistorySwipePath(
  path: HistorySwipePath,
  x: number,
  y: number,
  bendDistance?: number,
): HistorySwipePath | null {
  "worklet";
  const dx = x - path.x;
  const horizontalDistance = Math.abs(dx);
  const verticalDistance = Math.abs(y - path.y);
  const minY = Math.min(path.minY, y);
  const maxY = Math.max(path.maxY, y);
  let direction = path.direction;
  if (!direction) {
    if (
      horizontalDistance >= HISTORY_SWIPE_START_DISTANCE &&
      horizontalDistance >= verticalDistance * START_HORIZONTAL_RATIO
    ) {
      direction = dx > 0 ? "right" : "left";
    } else if (
      verticalDistance >= MAX_UNDECIDED_VERTICAL_DISTANCE ||
      (verticalDistance >= HISTORY_SWIPE_START_DISTANCE && verticalDistance >= horizontalDistance)
    ) {
      return null;
    }
  }

  const forwardDistance = direction === "left" ? -dx : dx;
  const driftLimit = Math.max(VERTICAL_JITTER_TOLERANCE, forwardDistance * VERTICAL_DRIFT_RATIO);
  if (direction && maxY - minY > driftLimit) return null;

  const bend =
    direction !== "left" && path.bend && bendDistance !== undefined
      ? advanceEdgeNavigationPath(path.bend, x, y, bendDistance)
      : null;
  if (bend?.phase === "up" || bend?.phase === "down") return null;

  return { ...path, minY, maxY, direction, bend };
}

/** 離指時の座標も検査し、設定距離を進んだ操作だけを確定する。 */
export function resolveHistorySwipeDirection(
  path: HistorySwipePath | null,
  x: number,
  y: number,
  distance: number,
  bendDistance?: number,
): Direction | null {
  "worklet";
  if (!path?.direction) return null;
  const forwardDistance = path.direction === "left" ? path.x - x : x - path.x;
  if (forwardDistance < distance) return null;
  return advanceHistorySwipePath(path, x, y, bendDistance)?.direction ?? null;
}
