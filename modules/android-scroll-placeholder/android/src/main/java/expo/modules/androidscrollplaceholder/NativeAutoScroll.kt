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
  private var lastCallback = 0L
  private var lastFrame = 0L
  private val pixels = AutoScrollPixelStep()
  private var position = 0

  fun update(scroll: ScrollView, speed: Double, end: Double) {
    if (!scroll.isAttachedToWindow || !speed.isFinite() || !end.isFinite() || speed <= 0) return
    val density = scroll.resources.displayMetrics.density
    limit = (end * density).roundToInt()
    if (pixelsPerSecond != speed * density) {
      clock.reset()
      pixels.reset()
    }
    pixelsPerSecond = speed * density
    if (target === scroll) return
    stop()
    val refreshRate = scroll.display?.refreshRate ?: 0f
    if (refreshRate > 0f) clock.reset((1_000_000_000.0 / refreshRate).toLong())
    position = scroll.scrollY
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
    pixels.reset()
  }

  override fun doFrame(frameTimeNanos: Long) {
    val view = target ?: return
    if (!view.isAttachedToWindow || !view.hasWindowFocus() || view.scrollY != position || view.scrollY >= limit) {
      stop()
      return
    }
    val callback = System.nanoTime()
    if (lastFrame != 0L) {
      val frameDuration = frameTimeNanos - lastFrame
      val elapsed = clock.advance(frameDuration, callback - lastCallback)
      val scale = pixelsPerSecond / 1_000_000_000.0
      val step = pixels.advance(elapsed * scale, minOf(frameDuration, 50_000_000L) * scale, clock.delayRatio)
      position += minOf(step, limit - position)
    }
    if (position != view.scrollY) {
      view.scrollTo(view.scrollX, position)
    } else {
      // 初回と端数を貯めるフレームでも描画を予約し、次の2回分が一度に表示されるのを防ぐ。
      view.postInvalidateOnAnimation()
    }
    lastCallback = callback
    lastFrame = frameTimeNanos
    Choreographer.getInstance().postFrameCallback(this)
  }
}
