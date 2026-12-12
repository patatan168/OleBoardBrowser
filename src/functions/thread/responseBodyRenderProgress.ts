/**
 * 長文レスの描画数を1ブロックだけ進め、一括Native View生成を避ける。
 * @param renderedCount 現在描画済みのブロック数。
 * @param chunkCount 本文全体のブロック数。
 * @returns 全体数を超えない次フレームの描画数。
 */
export function advanceResponseBodyRenderCount(renderedCount: number, chunkCount: number) {
  const total = Math.max(1, Math.floor(chunkCount));
  const current = Math.max(0, Math.floor(renderedCount));
  return Math.min(total, current + 1);
}

/** 可視部分と次の1ブロックを最初のcommitへ含める。末尾から入る場合は描画高に正の無限大を指定する。 */
export function getInitialResponseBodyRenderCount(chunkCount: number, bodyHeight: number, visibleHeight: number) {
  const total = Math.max(1, Math.floor(chunkCount));
  if (visibleHeight === Number.POSITIVE_INFINITY) return total;
  if (!Number.isFinite(bodyHeight) || bodyHeight <= 0 || !Number.isFinite(visibleHeight) || visibleHeight <= 0)
    return 1;
  return Math.min(total, Math.max(1, Math.ceil(visibleHeight / (bodyHeight / total)) + 1));
}

/**
 * 長文描画中に画像行と同じ高さを予約し、重いNative Viewのマウントだけを後段へ分離する。
 * @param thumbnailWidth 設定から求めたサムネイル幅。
 * @param includesImageActions 画像の一括操作行を表示するか。
 * @returns サムネイル上余白と操作行を含む予約高。
 */
export function getDeferredMediaMountHeight(thumbnailWidth: number, includesImageActions: boolean) {
  const width = Number.isFinite(thumbnailWidth) ? Math.max(1, thumbnailWidth) : 1;
  return Math.round(width * 0.65) + 10 + (includesImageActions ? 42 : 0);
}
