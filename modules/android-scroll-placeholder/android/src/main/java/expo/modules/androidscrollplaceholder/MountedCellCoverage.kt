package expo.modules.androidscrollplaceholder

import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToLong

/** 長いスレのFloat座標やdp換算の誤差を除き、両端を描画先の物理pixelで比較する。 */
private fun touchesInPixels(end: Double, start: Double, pixel: Double): Boolean {
  if (start <= end) return true
  if (pixel <= 0.0 || !pixel.isFinite() || !start.isFinite() || !end.isFinite()) return false
  if (start - end >= 2 * pixel) return false
  return (start / pixel).roundToLong() <= (end / pixel).roundToLong() + 1
}

/** 実Viewの帯だけを統合する。未配置の隙間は残し、1物理pixel以内の丸め差だけ吸収する。 */
internal fun mergeMountedCellCoverage(
  contentEnd: Double,
  ranges: List<Pair<Double, Double>>,
  pixelTolerance: Double,
): List<Double> {
  if (!contentEnd.isFinite() || contentEnd < 0.0) return emptyList()
  val result = mutableListOf(contentEnd)
  val tolerance = pixelTolerance.takeIf { it.isFinite() && it >= 0.0 } ?: 0.0
  val valid = ranges.filter { (start, end) -> start.isFinite() && end.isFinite() && end > start }
    .sortedBy { it.first }
  for ((rawStart, rawEnd) in valid) {
    val start = max(0.0, rawStart)
    val end = min(contentEnd, rawEnd)
    if (end <= start) continue
    if (result.size > 1 && touchesInPixels(result.last(), start, tolerance)) {
      result[result.lastIndex] = max(result.last(), end)
    } else {
      result.add(start)
      result.add(end)
    }
  }
  return result
}

/** 実文字がある連続帯だけへ移動できるか判定する。末尾は実コンテンツ高で収める。 */
internal fun isMountedViewportReady(coverage: List<Double>, offset: Double, viewport: Double, tolerance: Double): Boolean {
  if (coverage.isEmpty() || !offset.isFinite() || !viewport.isFinite() || viewport <= 0) return false
  val end = min(coverage[0], offset + viewport)
  for (index in 1 until coverage.size - 1 step 2) {
    if (touchesInPixels(offset, coverage[index], tolerance) && touchesInPixels(coverage[index + 1], end, tolerance)) return true
  }
  return false
}
