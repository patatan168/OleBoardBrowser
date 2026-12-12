package expo.modules.androidscrollplaceholder

import android.view.View
import android.view.ViewTreeObserver
import android.widget.ScrollView
import com.facebook.react.views.scroll.ReactScrollView
import kotlin.math.roundToInt

/** Fabricでセルの変位を確定した後、同じ描画フレーム内でScrollViewの原点を変更する。 */
internal class NativeScrollCorrection(
  private val host: View,
  private val target: () -> View?,
  private val canApplyAbsolute: (ScrollView, Int) -> Boolean = { _, _ -> true },
) {
  private val correction = ScrollCorrection()
  private var tree: ViewTreeObserver? = null
  private var pending: List<Double>? = null
  private val listener = ViewTreeObserver.OnPreDrawListener {
    applyPendingCorrection()
    true
  }

  /** 新しい命令がある間だけ描画前の監視を予約する。 */
  fun update(value: List<Double>) {
    if (value.size != 3 || value.any { !it.isFinite() } || correction.hasResolved(value[0].toLong())) return
    val next = combineScrollCorrections(pending, value)
    if (next === pending) return
    pending = next
    attach()
    host.invalidate()
  }

  /** 位置移動APIだけでは終了しないOverScrollerを、バー操作開始時に明示停止する。 */
  fun stopMomentum(sequence: Long) {
    val scroll = target() as? ReactScrollView ?: return
    if (correction.claimMomentumStop(sequence)) scroll.abortAnimation()
  }

  /** propsが接続より先に届いた場合も、接続後に未処理命令を反映する。 */
  fun attach() {
    if (tree != null || pending == null || !host.isAttachedToWindow) return
    tree = host.viewTreeObserver.also { it.addOnPreDrawListener(listener) }
  }

  /** 処理完了・画面離脱後に不要なフレーム呼び出しを残さない。 */
  fun detach() {
    tree?.takeIf { it.isAlive }?.removeOnPreDrawListener(listener)
    tree = null
  }

  /** 高さ変更による自動clampと二重補正しないよう、確定済みの絶対位置へ移す。 */
  private fun applyPendingCorrection() {
    val value = pending ?: return
    val scroll = target() as? ScrollView ?: return
    val relative = value[1] == 2.0
    val stopAtDestination = value[1] == 4.0
    val proposed = (value[2] * host.resources.displayMetrics.density).roundToInt().coerceAtLeast(0)
    if (stopAtDestination && !canApplyAbsolute(scroll, proposed)) {
      // Reactの通知を待つ往復を作らず、文字と実配置が揃った次の描画で適用する。
      host.postInvalidateOnAnimation()
      return
    }
    pending = null
    detach()
    val offset = correction.apply(value[0].toLong(), value[1] == 1.0 || relative || stopAtDestination,
      host.resources.displayMetrics.density.toDouble(), value[2], relative)
    offset?.let {
      if (stopAtDestination && scroll is ReactScrollView) scroll.abortAnimation()
      val position = if (relative) (scroll.scrollY + it).coerceAtLeast(0) else it
      if (relative && scroll is ReactScrollView) {
        // RN自身の可視位置維持と同じ処理で、描画直前の実位置と慣性を基準に補正する。
        scroll.scrollToPreservingMomentum(scroll.scrollX, position)
      } else scroll.scrollTo(scroll.scrollX, position)
    }
  }
}
