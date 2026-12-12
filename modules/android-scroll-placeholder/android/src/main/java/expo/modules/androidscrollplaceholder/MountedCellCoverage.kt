package expo.modules.androidscrollplaceholder

import kotlin.math.max
import kotlin.math.min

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
    if (result.size > 1 && start <= result.last() + tolerance) {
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
    if (coverage[index] <= offset + tolerance && coverage[index + 1] >= end - tolerance) return true
  }
  return false
}
