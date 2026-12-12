package expo.modules.androidscrollplaceholder

import kotlin.math.roundToInt

/** 同じ描画前に届いた差分は合算し、再送・旧世代は二重適用しない。 */
internal fun combineScrollCorrections(pending: List<Double>?, next: List<Double>): List<Double> {
  if (pending == null) return next
  if (next[0] <= pending[0]) return pending
  return if (pending[1] == 2.0 && next[1] == 2.0) {
    listOf(next[0], 2.0, pending[2] + next[2])
  } else next
}

/** 座標原点の変更を、描画とスクロールが同じ量だけ動く1回の更新にする。 */
internal class ScrollCorrection {
  private var appliedSequence = 0L
  private var stoppedSequence = 0L

  /** バー開始時の停止は配置補正と別の世代で管理し、再送で新しい慣性を止めない。 */
  fun claimMomentumStop(sequence: Long): Boolean {
    if (sequence <= stoppedSequence) return false
    stoppedSequence = sequence
    return true
  }

  /** 適用済み・取消済みの世代へ描画を予約し直さない。 */
  fun hasResolved(sequence: Long): Boolean = sequence <= appliedSequence

  /** 同じ世代の再送は移動せず、明示ジャンプによる取消も世代へ反映する。 */
  fun apply(sequence: Long, rebase: Boolean, density: Double, targetOffset: Double, relative: Boolean = false): Int? {
    if (hasResolved(sequence)) return null
    appliedSequence = sequence
    if (!rebase) return null
    val pixels = (targetOffset * density).roundToInt()
    return if (relative) pixels else pixels.coerceAtLeast(0)
  }
}
