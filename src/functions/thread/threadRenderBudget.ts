/** OSが認識するRAM量に応じ、レス本文の前後描画距離へ上限を設ける。 */

const GIBIBYTE = 1024 ** 3;

/**
 * RAM量が不明または少ない端末では従来値を維持し、余裕がある端末だけ先読みを広げる。
 * CPU性能の推定には使わず、メディアの稼働範囲・同時描画件数の上限は変更しない。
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
