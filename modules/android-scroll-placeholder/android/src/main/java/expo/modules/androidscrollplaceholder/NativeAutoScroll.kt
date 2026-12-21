package expo.modules.androidscrollplaceholder

import android.view.Choreographer
import android.widget.ScrollView
import kotlin.math.roundToInt

/** 配置済みの区間だけを描画フレームの時刻で進める。操作や再配置で座標が変われば譲る。 */
internal class NativeAutoScroll : Choreographer.FrameCallback {
  private var target: ScrollView? = null
  private var limit = 0
  private var pixelsPerSecond = 0.0
  private val clock = AutoScrollFrameClock()
  private var lastFrame = 0L
  private var position = 0.0

  fun update(scroll: ScrollView, speed: Double, end: Double) {
    if (!scroll.isAttachedToWindow || !speed.isFinite() || !end.isFinite() || speed <= 0) return
    val density = scroll.resources.displayMetrics.density
    limit = (end * density).roundToInt()
    if (pixelsPerSecond != speed * density) clock.reset()
    pixelsPerSecond = speed * density
    if (target === scroll) return
    stop()
    position = scroll.scrollY.toDouble()
    target = scroll
    Choreographer.getInstance().postFrameCallback(this)
  }

  fun stop(tag: Int? = null) {
    val view = target ?: return
    if (tag != null && view.id != tag) return
    Choreographer.getInstance().removeFrameCallback(this)
    target = null
    lastFrame = 0L
    clock.reset()
  }

  override fun doFrame(frameTimeNanos: Long) {
    val view = target ?: return
    if (!view.isAttachedToWindow || !view.hasWindowFocus() || view.scrollY != position.roundToInt() || view.scrollY >= limit) {
      stop()
      return
    }
    if (lastFrame != 0L) {
      val elapsed = clock.advance(frameTimeNanos - lastFrame)
      position = minOf(limit.toDouble(), position + pixelsPerSecond * elapsed / 1_000_000_000.0)
      val next = position.roundToInt()
      if (next != view.scrollY) view.scrollTo(view.scrollX, next)
    }
    lastFrame = frameTimeNanos
    Choreographer.getInstance().postFrameCallback(this)
  }
}
