/** OSが認識するRAM量に応じ、レス本文の前後描画距離へ上限を設ける。 */

const GIBIBYTE = 1024 ** 3;

/**
 * RAM量が不明または少ない端末では従来値を維持し、余裕がある端末だけ先読みを広げる。
 * CPU性能の推定には使わず、同時描画件数の上限は変更しない。
 * @param viewportHeight 表示領域の高さ（論理ピクセル）。
 * @param totalMemory OSが認識する総RAMのバイト数。アプリの空きメモリではない。
 * @returns 画面の前後それぞれに確保する描画距離。
 */
export function getThreadDrawDistance(viewportHeight: number, totalMemory: number | null): number {
  const memory = totalMemory !== null && Number.isFinite(totalMemory) ? Math.max(0, totalMemory) : 0;
  const height = Number.isFinite(viewportHeight) ? Math.max(0, viewportHeight) : 0;
  const ratio = memory >= 6 * GIBIBYTE ? 2.4 : memory >= 4 * GIBIBYTE ? 2 : 1.6;
  return Math.min(ratio * 1000, Math.max(800, Math.round(height * ratio)));
}

/**
 * フリックの合間も前後の画像を準備しておく距離を、端末の描画予算と画面高で制限する。
 * @param drawDistance メモリ容量に応じた片側の描画距離。
 * @param viewportHeight レス一覧の表示高。
 * @returns 前後それぞれに残す距離。未計測時は追加しない。
 */
export function getThreadMediaReserve(drawDistance: number, viewportHeight: number): number {
  if (!(drawDistance > 0 && viewportHeight > 0)) return 0;
  return Math.min(3 * drawDistance, 4.5 * viewportHeight);
}

/** ポップアップ端で余った描画距離を反対側に振り分け、往復しても合計予算を増やさない。 */
export function getPopupDrawReserve(drawDistance: number, viewportHeight: number, offset: number, totalHeight: number) {
  const reserve = Math.max(0, Math.min(2 * drawDistance, 4 * viewportHeight));
  const before = Math.max(0, offset);
  const after = Math.max(0, totalHeight - viewportHeight - before);
  return {
    before: Math.min(before, reserve + Math.max(0, reserve - after)),
    after: Math.min(after, reserve + Math.max(0, reserve - before)),
  };
}
