package expo.modules.androidscrollplaceholder

/** 単発の描画遅延による跳ねを抑え、余った時間を後続のフレームに分配する。 */
internal class AutoScrollFrameClock {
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
  private var stableSteps = 0
  private var smoothingFrames = 0
  private var carry = 0L

  fun reset() {
    previous = Long.MAX_VALUE
    older = Long.MAX_VALUE
    recent.fill(0L)
    // averagesは2区間が揃うまで参照しないため、古い値はすべて上書きされる。
    delayedFrames = 0
    cursor = 0
    lastStep = 0L
    olderStep = 0L
    lastMotion = 0L
    settling = false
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
  fun advance(elapsedNanos: Long): Long {
    if (elapsedNanos <= 0L) return 0L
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
    val target = if (smoothingFrames > 0) {
      smoothingFrames--
      if (hasTwoWindows) {
        settling = true
        // 一定周期に収束したら、端数を残さずその周期に合わせる。
        if (stableSteps == recent.size) step else lastMotion + (step - lastMotion) / 24
      } else (step + 2 * lastStep + olderStep) / 4
    } else step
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
