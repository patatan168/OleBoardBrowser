package expo.modules.androidscrollplaceholder

/** 単発の描画遅延による跳ねを抑え、余った時間を後続のフレームに分配する。 */
internal class AutoScrollFrameClock {
  private var previous = Long.MAX_VALUE
  private var older = Long.MAX_VALUE
  private var carry = 0L

  fun reset() {
    previous = Long.MAX_VALUE
    older = Long.MAX_VALUE
    carry = 0L
  }

  /** 通常は実時間どおり進める。長い間隔が続いた場合は新しい描画周期に追従する。 */
  fun advance(elapsedNanos: Long): Long {
    if (elapsedNanos <= 0L) return 0L
    val elapsed = minOf(elapsedNanos, 32_000_000L)
    // 2回連続の描画遅れは吸収し、3回続いたら新しい周期として扱う。
    val interval = minOf(older, previous, elapsed)
    older = previous
    previous = elapsed
    val available = minOf(elapsedNanos, interval * 2) + carry
    val step = minOf(available, interval + interval / 8, 32_000_000L)
    carry = minOf(available - step, interval * 2, 32_000_000L)
    return step
  }
}
