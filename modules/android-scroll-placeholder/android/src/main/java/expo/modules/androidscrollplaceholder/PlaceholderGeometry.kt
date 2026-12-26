package expo.modules.androidscrollplaceholder

import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min

/** 空の仮表示を再利用できるのは、実Viewの再検査が不要で、移動先全体が配置済みのときだけ。 */
internal fun canReuseEmptyPlaceholder(
  wasEmpty: Boolean,
  verifyMountedCells: Boolean,
  coverage: List<Double>,
  scrollY: Int,
  height: Int,
  density: Float,
): Boolean {
  if (!wasEmpty || verifyMountedCells || density <= 0f) return false
  // onDrawと同じ精度で境界を判定し、1pxでも欠ければ再描画する。
  return isMountedViewportReady(coverage, scrollY / density.toDouble(), (height / density).toDouble(), 0.0)
}

/** JS版と同じdp座標で、未配置区間の背景と、その区間に完全に収まる線だけを列挙する。 */
internal inline fun visitPlaceholderGeometry(
  offset: Double,
  viewportHeight: Double,
  coverage: List<Double>,
  background: (top: Double, bottom: Double) -> Unit,
  line: (top: Double, patternIndex: Int) -> Unit,
) {
  if (!offset.isFinite() || !viewportHeight.isFinite() || viewportHeight <= 0 || coverage.isEmpty()) return
  val contentEnd = coverage[0]
  if (!contentEnd.isFinite() || contentEnd <= 0) return
  val spacing = 32.0
  val lineHeight = 7.0
  val origin = floor(offset / (spacing * 3)) * spacing * 3
  val phase = origin - offset
  val lineCount = ceil(viewportHeight / spacing).toInt() + 3
  val rangeCount = (coverage.size - 1) / 2
  for (gap in 0..rangeCount) {
    val start = max(0.0, if (gap == 0) 0.0 else coverage[gap * 2])
    val end = min(contentEnd, if (gap == rangeCount) contentEnd else coverage[gap * 2 + 1])
    if (!start.isFinite() || !end.isFinite()) continue
    val top = max(0.0, start - offset)
    val bottom = min(viewportHeight, end - offset)
    if (bottom <= top) continue
    background(top, bottom)
    val firstLine = max(0, ceil((start - origin) / spacing).toInt())
    val lastLine = min(lineCount - 1, floor((end - lineHeight - origin) / spacing).toInt())
    if (lastLine < firstLine) continue
    for (index in firstLine..lastLine) {
      val y = phase + index * spacing
      if (y < viewportHeight && y + lineHeight > 0) line(y, index % 3)
    }
  }
}
