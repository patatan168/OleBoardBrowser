/** 板一覧とレス一覧で描画済み範囲を維持できるか、スクロール座標から判定する。 */

/**
 * 表示領域が描画済みで、進行方向に先読みの余裕が残っているか返す。
 * @param windowStart 描画済み範囲の上端。
 * @param windowEnd 描画済み範囲の下端。
 * @param logicalOffset 表示領域の上端。
 * @param viewportHeight 表示領域の高さ。
 * @param direction スクロール方向。停止時は先読みの余裕を問わない。
 * @param minimumReserve 進行方向に残す先読み距離。
 */
export function canKeepVirtualizedWindow(
  windowStart: number,
  windowEnd: number,
  logicalOffset: number,
  viewportHeight: number,
  direction: -1 | 0 | 1,
  minimumReserve: number,
): boolean {
  const viewportStart = Math.max(0, logicalOffset);
  const viewportEnd = viewportStart + Math.max(0, viewportHeight);
  const reserve = Math.max(0, minimumReserve);
  if (viewportStart < windowStart || viewportEnd > windowEnd) return false;
  if (direction > 0 && windowEnd - viewportEnd <= reserve) return false;
  return !(direction < 0 && viewportStart - windowStart <= reserve);
}
