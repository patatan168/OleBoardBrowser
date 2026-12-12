package expo.modules.androidscrollplaceholder

import kotlin.math.abs
import kotlin.math.max

/** 未配置帯と移動量を描画ごとに集計する。本文・識別子を保持せず、ログは区間終了時だけ出す。 */
internal class CoverageDiagnostics {
  private var draws = 0
  private var gapDraws = 0
  private var lineDraws = 0
  private var maximumGapDp = 0.0
  private var distanceDp = 0.0
  private var peakVelocityDpPerMs = 0.0
  private var firstTimeMs = 0L
  private var lastTimeMs = 0L
  private var previousOffsetDp = 0.0

  /** 実scrollYと仮表示の幾何を記録する。描画済みセルが仮表示を覆う場合は別途録画で照合する。 */
  fun record(gapDp: Double, lines: Int, offsetDp: Double, timeMs: Long) {
    if (draws == 0) firstTimeMs = timeMs
    else {
      val delta = abs(offsetDp - previousOffsetDp)
      distanceDp += delta
      val elapsed = timeMs - lastTimeMs
      if (elapsed > 0) peakVelocityDpPerMs = max(peakVelocityDpPerMs, delta / elapsed)
    }
    draws++
    if (gapDp > 0) gapDraws++
    if (lines > 0) lineDraws++
    maximumGapDp = max(maximumGapDp, gapDp)
    previousOffsetDp = offsetDp
    lastTimeMs = timeMs
  }

  /** 区間の数値だけを返し、次の操作へ持ち越さない。未観測の区間は成功値にせずnullにする。 */
  fun finish(): Map<String, Number>? {
    if (draws == 0) return null
    val summary = mapOf<String, Number>(
      "draws" to draws,
      "coverageGapDraws" to gapDraws,
      "skeletonLineDraws" to lineDraws,
      "maximumGapDp" to maximumGapDp,
      "distanceDp" to distanceDp,
      "peakVelocityDpPerMs" to peakVelocityDpPerMs,
      "durationMs" to lastTimeMs - firstTimeMs,
    )
    draws = 0
    gapDraws = 0
    lineDraws = 0
    maximumGapDp = 0.0
    distanceDp = 0.0
    peakVelocityDpPerMs = 0.0
    return summary
  }
}
