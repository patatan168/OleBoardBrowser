package expo.modules.androidscrollplaceholder

import kotlin.math.abs

/** 単発の描画遅延による跳ねを抑え、余った時間を後続のフレームに分配する。 */
internal class AutoScrollFrameClock {
  private val smoothingPeriod = 46
  private var lastDuration = 0L
  private var priorDuration = 0L
  private var previous = Long.MAX_VALUE
  private var older = Long.MAX_VALUE
  private val recent = LongArray(8)
  private val averages = LongArray(recent.size)
  private var delayedFrames = 0
  private val hasTwoWindows get() = delayedFrames == recent.size * 2
  private var cursor = 0
  private var lastStep = 0L
  private var olderStep = 0L
  private var lastMotion = 0L
  private var settling = false
  private var regularFrames = 0
  private val regularCadence get() = regularFrames == recent.size * 2
  private var baseInterval = 0L
  private var stableSteps = 0
  private var smoothingFrames = 0
  private var carry = 0L

  /** 補正量が通常周期の1/64を下回ったら、端数の許容幅を徐々に戻す。 */
  val delayRatio: Double
    get() = if (regularCadence) ((lastMotion - baseInterval) * 64.0 / baseInterval).coerceIn(0.0, 1.0) else 0.0

  /** 開始直後の描画遅延を通常周期と誤認しないよう、表示中の画面の周期を初期値に使う。 */
  fun reset(initialInterval: Long = Long.MAX_VALUE) {
    lastDuration = 0L
    priorDuration = 0L
    previous = initialInterval
    older = Long.MAX_VALUE
    recent.fill(0L)
    // averagesは2区間が揃うまで参照しないため、古い値はすべて上書きされる。
    delayedFrames = 0
    cursor = 0
    lastStep = 0L
    olderStep = 0L
    lastMotion = 0L
    settling = false
    regularFrames = 0
    baseInterval = 0L
    stableSteps = 0
    smoothingFrames = 0
    carry = 0L
  }

  /** 遅れが繰り返されるときだけ、直近の平均描画間隔まで移動量の上限を緩める。 */
  private fun stepLimit(interval: Long, elapsed: Long): Long {
    recent[cursor] = elapsed
    cursor = (cursor + 1) % recent.size
    val normalLimit = interval + interval / 8
    var lateFrames = 0
    var extra = 0L
    for (sample in recent) {
      if (sample > normalLimit) lateFrames++
      extra += (sample - interval).coerceIn(0L, interval * 2)
    }
    // 描画周期が安定したら、散発的な遅れにも平滑化を適用する。微小な時刻の揺れは許容する。
    if (abs(interval - baseInterval) > interval / 32) {
      baseInterval = interval
      regularFrames = 0
    }
    // 直近8回のうち6回以上が遅れたら通常周期の想定を外す。中間の負荷では判定を維持する。
    if (lateFrames >= recent.size * 3 / 4 || (hasTwoWindows && !regularCadence)) {
      regularFrames = 0
    } else if (lateFrames <= 1 && !regularCadence) {
      regularFrames++
    }
    // 連続した2回の遅れは単発と同様に扱い、間に通常の描画を挟めば早めに平滑化する。
    val repeated = lateFrames == 2 && (smoothingFrames > 0 || (previous <= normalLimit && elapsed > normalLimit))
    if (lateFrames < 3 && !repeated) {
      delayedFrames = 0
      return normalLimit
    }
    if (carry > 0L || elapsed > normalLimit) smoothingFrames = 3
    // 交互に遅れる場合の一定の移動幅を保ち、3周期を超える繰越だけを追加配分する。
    val catchUp = (carry - interval * 3).coerceAtLeast(0L) / recent.size
    // 遅れが続く間は直近16回を均等に平均し、古い遅延が抜ける際の段差を抑える。
    val current = interval + extra / recent.size
    val prior = averages[cursor]
    averages[cursor] = current
    delayedFrames = minOf(delayedFrames + 1, recent.size * 2)
    val average = if (hasTwoWindows) (current + prior) / 2 else current
    return maxOf(normalLimit, average) + catchUp
  }

  /** 通常は実時間どおり進める。長い間隔が続いた場合は新しい描画周期に追従する。 */
  fun advance(elapsedNanos: Long, callbackInterval: Long = 0L): Long {
    // Androidでは2周期分の通知の直後、または通常の1周期を挟んで時刻が重複する。
    // 実時間が進んだ通知に限り、先に計上済みの1周期を一度だけ分配する。
    if (elapsedNanos == 0L && baseInterval > 0L && callbackInterval > 0L) {
      val tolerance = baseInterval / 32
      val lag = when {
        abs(lastDuration - 2 * baseInterval) <= tolerance -> 1
        abs(lastDuration - baseInterval) <= tolerance && abs(priorDuration - 2 * baseInterval) <= tolerance -> 2
        else -> return 0L
      }
      lastDuration = 0L
      priorDuration = 0L
      // 周期が安定するまでは遅延頻度の判定を変えず、繰越分だけを消費する。
      // 単発の遅れでは既に1フレームごとに最大1/8周期ずつ分配している。
      val remaining = carry
      carry = (carry - baseInterval).coerceAtLeast(0L)
      if (!regularCadence) {
        return remaining.coerceIn(baseInterval - lag * (baseInterval / 8), baseInterval)
      }
      // 安定後は追加時間ゼロで移動平均を更新し、対応する遅延標本を通常周期へ戻す。
      lastMotion -= lastMotion / smoothingPeriod
      if (lag == 1) previous = baseInterval else older = baseInterval
      recent[(cursor + recent.size - lag) % recent.size] = baseInterval
      return lastMotion
    }
    if (elapsedNanos <= 0L) return 0L
    priorDuration = lastDuration
    lastDuration = elapsedNanos
    val elapsed = minOf(elapsedNanos, 32_000_000L)
    // 平滑化中は3回続けて遅れても、直近8回から通常周期が消えるまで急に倍速にしない。
    var interval = minOf(older, previous, elapsed)
    if (smoothingFrames > 0) {
      for (sample in recent) if (sample > 0) interval = minOf(interval, sample)
    }
    // 50ms以内の遅れは最大3周期まで分散する。長い停止は従来どおり2周期に制限する。
    val duration = minOf(elapsedNanos, if (elapsedNanos <= 50_000_000L) interval * 3 else interval * 2)
    val limit = stepLimit(interval, duration)
    older = previous
    previous = elapsed
    val available = duration + carry
    // 3回連続の描画遅延で通常周期がいきなり上限に達しても、移動幅は段階的に増やす。
    val maxStep = if (interval == 32_000_000L && lastStep > 0L) {
      minOf(lastStep + 4_000_000L, 32_000_000L)
    } else 32_000_000L
    val step = minOf(available, limit, maxStep)
    carry = minOf(available - step, interval * 4, 64_000_000L)
    // 描画遅延が続く間は直前の移動量を優先し、細かな時間の揺れをピクセル移動に伝えにくくする。
    stableSteps = if (step == lastStep) minOf(stableSteps + 1, recent.size) else 1
    val smoothing = smoothingFrames > 0
    if (smoothing) smoothingFrames--
    if (smoothing && hasTwoWindows) settling = true
    val target = when {
      // 通常周期では繰越を含むstepを再度ならさず、実際の遅れをそのフレームから反映する。
      regularCadence -> minOf(maxStep, lastMotion + (duration - lastMotion) / smoothingPeriod)
      smoothing && hasTwoWindows && stableSteps < recent.size ->
        lastMotion + (step - lastMotion) / 24
      smoothing && !hasTwoWindows -> (step + 2 * lastStep + olderStep) / 4
      else -> step
    }
    // 遅延が解消した瞬間も滑らかに通常周期へ戻す。
    val motion = if (settling) {
      val maxChange = (interval / 16).coerceAtLeast(1L)
      target.coerceIn(lastMotion - maxChange, lastMotion + maxChange)
    } else target
    if (!hasTwoWindows && motion == target) settling = false
    olderStep = lastStep
    lastStep = step
    lastMotion = motion
    return motion
  }
}
