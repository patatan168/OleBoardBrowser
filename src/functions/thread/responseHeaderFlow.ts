/** レスヘッダーの描画と仮想スクロール推定で共有する、ブロック間隔と行詰め規則。 */

/** 半角空白相当の間隔を、文字サイズに追従させる。 */
export function getResponseHeaderBlockGap(fontSize: number) {
  return fontSize / 4;
}

/**
 * 各ブロックを順番に行へ詰め、行末で分割せず次の行へ送った場合の行数を返す。
 * 横幅全体より長いブロックだけは、独立した複数行として扱う。
 */
export function estimateResponseHeaderBlockLines(
  widths: readonly number[],
  contentWidth: number,
  gap: number,
  keepNumberWithNext = false,
) {
  const capacity = Math.max(1, contentWidth);
  let completedLines = 0;
  let rowWidth = 0;
  let rowLines = 1;
  let start = 0;
  if (keepNumberWithNext && widths.length >= 2) {
    const remainingWidth = Math.max(1, capacity - widths[0] - gap);
    rowWidth = Math.min(capacity, widths[0] + gap + widths[1]);
    rowLines = Math.max(1, Math.ceil(widths[1] / remainingWidth));
    start = 2;
  }
  for (let index = start; index < widths.length; index += 1) {
    const width = widths[index];
    const blockWidth = Math.min(capacity, width);
    const spacing = rowWidth > 0 ? gap : 0;
    if (rowWidth > 0 && rowWidth + spacing + blockWidth > capacity) {
      completedLines += rowLines;
      rowWidth = 0;
      rowLines = 1;
    }
    rowWidth += (rowWidth > 0 ? gap : 0) + blockWidth;
    rowLines = Math.max(rowLines, Math.ceil(width / capacity));
  }
  return completedLines + rowLines;
}
