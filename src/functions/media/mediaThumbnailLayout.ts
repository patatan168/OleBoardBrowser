/** 横並びサムネイルの表示範囲とレス操作用の余白を計算する。 */

/**
 * サムネイル列の末尾から表示領域右端までに残るレス操作用の幅を返す。
 * @param viewportWidth サムネイル表示領域の幅。
 * @param mediaCount 表示するサムネイル数。
 * @param thumbnailWidth サムネイル1件の幅。
 * @param gap サムネイル間と余白操作面の間隔。
 * @returns 横スクロール内容と重ならない余白幅。
 */
export function getMediaBlankTargetWidth(
  viewportWidth: number,
  mediaCount: number,
  thumbnailWidth: number,
  gap: number,
) {
  const safeViewportWidth = Number.isFinite(viewportWidth) ? Math.max(0, viewportWidth) : 0;
  const safeMediaCount = Number.isFinite(mediaCount) ? Math.max(0, Math.floor(mediaCount)) : 0;
  const safeThumbnailWidth = Number.isFinite(thumbnailWidth) ? Math.max(0, thumbnailWidth) : 0;
  const safeGap = Number.isFinite(gap) ? Math.max(0, gap) : 0;
  if (safeMediaCount === 0) return 0;
  return Math.max(0, safeViewportWidth - safeMediaCount * safeThumbnailWidth - safeMediaCount * safeGap);
}

/** 見えるカードと左右の先読みだけに画像Viewを割り当てる。 */
export function getMediaPreviewWindow(
  firstVisibleIndex: number,
  viewportWidth: number,
  itemCount: number,
  itemWidth: number,
  gap: number,
  horizontalScrollStarted = true,
) {
  const stride = itemWidth + gap;
  const visibleCount = Math.ceil(viewportWidth / stride);
  // 横送り前も右端に一部見えるカードの次を1枚だけ先読みし、最初のスワイプに備える。
  if (!horizontalScrollStarted) return { start: 0, end: Math.min(itemCount - 1, visibleCount) };
  const maximumScrollIndex = Math.max(0, Math.floor((stride * itemCount - gap - viewportWidth) / stride));
  const first = Math.max(0, Math.min(firstVisibleIndex, maximumScrollIndex));
  return {
    start: Math.max(0, first - 1),
    end: Math.min(itemCount - 1, first + visibleCount + 1),
  };
}

/** 実測幅でサムネイルの表示範囲か右余白が変わるときだけ、画像列の更新を要求する。 */
export function hasMediaPreviewViewportChanged(
  previousWidth: number,
  nextWidth: number,
  firstVisibleIndex: number,
  itemCount: number,
  itemWidth: number,
  gap: number,
  horizontalScrollStarted = true,
) {
  if (previousWidth === nextWidth) return false;
  if (
    getMediaBlankTargetWidth(previousWidth, itemCount, itemWidth, gap) !==
    getMediaBlankTargetWidth(nextWidth, itemCount, itemWidth, gap)
  ) {
    return true;
  }
  const previousWindow = getMediaPreviewWindow(
    firstVisibleIndex,
    previousWidth,
    itemCount,
    itemWidth,
    gap,
    horizontalScrollStarted,
  );
  const nextWindow = getMediaPreviewWindow(
    firstVisibleIndex,
    nextWidth,
    itemCount,
    itemWidth,
    gap,
    horizontalScrollStarted,
  );
  return previousWindow.start !== nextWindow.start || previousWindow.end !== nextWindow.end;
}
