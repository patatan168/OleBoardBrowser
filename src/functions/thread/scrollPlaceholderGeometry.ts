/** 本文の再描画を待たず、画面側のスクロール位置から仮表示の位置と可否を求める。 */

export const SCROLL_PLACEHOLDER_SPACING = 32;
export const SCROLL_PLACEHOLDER_LINE_HEIGHT = 7;
const PLACEHOLDER_CYCLE_HEIGHT = SCROLL_PLACEHOLDER_SPACING * 3;

/** 同じReact commitで配置したレス群の物理座標。末尾の操作領域は含めない。 */
export type ScrollPlaceholderCoverage = Readonly<{
  contentEnd: number;
  ranges: readonly Readonly<{ start: number; end: number }>[];
}>;

/** 未描画区間の背景を画面内に切り取り、実レスや本文外への透過色の重ね塗りを防ぐ。 */
export function resolveScrollPlaceholderBackground(
  gapIndex: number,
  physicalOffset: number,
  viewportHeight: number,
  coverage: ScrollPlaceholderCoverage,
): { translateY: number; height: number } {
  "worklet";
  if (!Number.isFinite(physicalOffset) || !Number.isFinite(viewportHeight) || gapIndex > coverage.ranges.length) {
    return { translateY: 0, height: 0 };
  }
  const start = Math.max(0, coverage.ranges[gapIndex - 1]?.end ?? 0);
  const end = Math.min(coverage.contentEnd, coverage.ranges[gapIndex]?.start ?? coverage.contentEnd);
  const top = Math.max(0, start - physicalOffset);
  const bottom = Math.min(viewportHeight, end - physicalOffset);
  return { translateY: top, height: Math.max(0, bottom - top) };
}

/** 画面内に未描画区間がある時だけ、線ごとの追従処理を動かす。 */
export function hasVisibleScrollPlaceholderGap(
  physicalOffset: number,
  viewportHeight: number,
  coverage: ScrollPlaceholderCoverage,
): boolean {
  "worklet";
  for (let index = 0; index <= coverage.ranges.length; index++) {
    if (resolveScrollPlaceholderBackground(index, physicalOffset, viewportHeight, coverage).height > 0) return true;
  }
  return false;
}

/** 線の太さ・周期を保ったまま、未描画区間に完全に入る線だけをまとめて切り取る。 */
export function resolveScrollPlaceholderPatternClip(
  gapIndex: number,
  physicalOffset: number,
  viewportHeight: number,
  coverage: ScrollPlaceholderCoverage,
): { translateY: number; height: number; patternTranslation: number } {
  "worklet";
  const empty = { translateY: 0, height: 0, patternTranslation: 0 };
  if (!Number.isFinite(physicalOffset) || !Number.isFinite(viewportHeight) || gapIndex > coverage.ranges.length) {
    return empty;
  }
  const origin = Math.floor(physicalOffset / PLACEHOLDER_CYCLE_HEIGHT) * PLACEHOLDER_CYCLE_HEIGHT;
  const phase = origin - physicalOffset;
  const start = Math.max(0, coverage.ranges[gapIndex - 1]?.end ?? 0);
  const end = Math.min(coverage.contentEnd, coverage.ranges[gapIndex]?.start ?? coverage.contentEnd);
  const firstLine = Math.max(0, Math.ceil((start - origin) / SCROLL_PLACEHOLDER_SPACING));
  const lastLine = Math.floor((end - SCROLL_PLACEHOLDER_LINE_HEIGHT - origin) / SCROLL_PLACEHOLDER_SPACING);
  if (lastLine < firstLine) return empty;
  const top = Math.max(0, phase + firstLine * SCROLL_PLACEHOLDER_SPACING);
  const bottom = Math.min(
    viewportHeight,
    phase + lastLine * SCROLL_PLACEHOLDER_SPACING + SCROLL_PLACEHOLDER_LINE_HEIGHT,
  );
  return { translateY: top, height: Math.max(0, bottom - top), patternTranslation: phase - top };
}

/** 全レス数に依存せず、画面を覆う最小限の線だけを常駐させる。 */
export function getScrollPlaceholderLineCount(viewportHeight: number): number {
  if (!Number.isFinite(viewportHeight) || viewportHeight <= 0) return 0;
  return Math.ceil(viewportHeight / SCROLL_PLACEHOLDER_SPACING) + 3;
}

/**
 * 線をスクロールと同じ距離だけ動かし、生成済みレスと本文外では非表示にする。
 * coverageは開始順で重ならない区間。JSが止まっても同じcoverageと最新のnative offsetで判定できる。
 */
export function resolveScrollPlaceholderLine(
  lineIndex: number,
  physicalOffset: number,
  coverage: ScrollPlaceholderCoverage,
): { translateY: number; visible: boolean } {
  "worklet";
  if (!Number.isFinite(physicalOffset)) return { translateY: 0, visible: false };
  const top =
    Math.floor(physicalOffset / PLACEHOLDER_CYCLE_HEIGHT) * PLACEHOLDER_CYCLE_HEIGHT +
    lineIndex * SCROLL_PLACEHOLDER_SPACING;
  const bottom = top + SCROLL_PLACEHOLDER_LINE_HEIGHT;
  const translateY = top - physicalOffset;
  if (top < 0 || bottom > coverage.contentEnd) return { translateY, visible: false };
  for (const range of coverage.ranges) {
    if (range.start >= bottom) break;
    if (range.end > top) return { translateY, visible: false };
  }
  return { translateY, visible: true };
}
