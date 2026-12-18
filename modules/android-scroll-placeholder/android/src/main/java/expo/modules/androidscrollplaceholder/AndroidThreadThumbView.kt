package expo.modules.androidscrollplaceholder

import android.content.Context
import android.view.MotionEvent
import android.view.View
import com.facebook.react.uimanager.events.NativeGestureUtil
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.abs

/** つまみをAndroid側で追従させ、レス一覧にはJavaScriptが受け取れる最新位置を渡す。 */
class AndroidThreadThumbView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private class DragSample(val generation: Int, @Volatile var top: Double) {
    val awaitingRead = AtomicBoolean()
  }

  companion object {
    private val activeSamples = ConcurrentHashMap<Int, DragSample>()

    /** JavaScriptが一覧を動かす直前に最新の指位置を読み、次の位置通知を許可する。 */
    internal fun takeTop(tag: Int, generation: Int): Double? {
      val sample = activeSamples[tag] ?: return null
      if (sample.generation != generation) return null
      sample.awaitingRead.set(false)
      return sample.top
    }
  }

  private var sample: DragSample? = null
  private val onDragStart by EventDispatcher<Map<String, Any>>()
  private val onDragMove by EventDispatcher<Map<String, Any>> { dragGeneration.toShort() }
  private val onDragEnd by EventDispatcher<Map<String, Any>>()
  private val density = resources.displayMetrics.density
  private var dragGeneration = 0
  private var startX = 0f
  private var startY = 0f
  private var startTranslation = 0f
  private var pendingTranslation = 0f
  private var idleTranslation = 0f
  private var hasNativeGesture = false
  private var tracking = false
  private var dragging = false
  private var frameScheduled = false
  private val applyTranslation = Runnable {
    frameScheduled = false
    if (dragging && translationY != pendingTranslation) {
      translationY = pendingTranslation
      sample?.let {
        it.top = (translationY / density).toDouble()
        if (it.awaitingRead.compareAndSet(false, true)) onDragMove(eventPosition())
      }
    }
  }

  // 可視範囲の子ViewはFabricが個別に計測・配置する。LinearLayoutによる再計測を避ける。
  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
    setMeasuredDimension(MeasureSpec.getSize(widthMeasureSpec), MeasureSpec.getSize(heightMeasureSpec))
  }

  override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) = Unit

  /** 一覧から届く座標は指の操作が続いていない場合だけ適用する。 */
  internal fun updateIdleTop(top: Double?) {
    if (top == null || !top.isFinite()) return
    idleTranslation = top.toFloat() * density
    if (!tracking) translationY = idleTranslation
  }

  private fun eventPosition() = mapOf<String, Any>(
    "top" to (translationY / density).toDouble(),
    "tag" to id,
    "generation" to dragGeneration,
  )

  /** 指の位置を、つまみ全体がトラックに収まる範囲へ丸める。 */
  private fun targetTop(rawY: Float): Float {
    val trackHeight = (parent as? View)?.height ?: height
    val travel = (trackHeight - height).coerceAtLeast(0).toFloat()
    return (startTranslation + rawY - startY).coerceIn(0f, travel)
  }

  // Androidのタッチ対象は常につまみ本体にする。
  override fun onInterceptTouchEvent(event: MotionEvent): Boolean = true

  /** 始点からの画面座標を使い、複数のMOVEのうち最新だけを描画に渡す。 */
  override fun onTouchEvent(event: MotionEvent): Boolean {
    when (event.actionMasked) {
      MotionEvent.ACTION_DOWN -> {
        tracking = true
        dragging = false
        startX = event.rawX
        startY = event.rawY
        startTranslation = translationY
      }
      MotionEvent.ACTION_MOVE -> {
        if (!tracking) return true
        if (!dragging && abs(event.rawX - startX) > 10f * density) {
          endTouch()
          return true
        }
        if (dragging || abs(event.rawY - startY) > 6f * density) {
          if (!dragging) {
            dragging = true
            dragGeneration++
            sample = DragSample(dragGeneration, (translationY / density).toDouble()).also {
              activeSamples[id] = it
            }
            parent?.requestDisallowInterceptTouchEvent(true)
            hasNativeGesture = true
            NativeGestureUtil.notifyNativeGestureStarted(this, event)
            onDragStart(eventPosition())
          }
          pendingTranslation = targetTop(event.rawY)
          if (!frameScheduled) {
            frameScheduled = true
            postOnAnimation(applyTranslation)
          }
        }
      }
      MotionEvent.ACTION_UP -> {
        if (dragging) {
          translationY = targetTop(event.rawY)
          onDragEnd(eventPosition())
        } else if (tracking) performClick()
        endTouch()
        endNativeGesture(event)
      }
      MotionEvent.ACTION_POINTER_DOWN, MotionEvent.ACTION_CANCEL -> {
        if (dragging) {
          translationY = pendingTranslation
          onDragEnd(eventPosition())
        }
        endTouch()
        if (event.actionMasked == MotionEvent.ACTION_CANCEL) endNativeGesture(event)
      }
    }
    return true
  }

  override fun performClick(): Boolean = super.performClick()

  override fun onDetachedFromWindow() {
    endTouch()
    super.onDetachedFromWindow()
  }

  /** 次のタッチ列に先行操作の通知抑止を残さない。 */
  private fun endNativeGesture(event: MotionEvent) {
    if (!hasNativeGesture) return
    hasNativeGesture = false
    NativeGestureUtil.notifyNativeGestureEnded(this, event)
  }

  /** 通知中の世代と描画予約を解除し、古い位置を次のドラッグへ残さない。 */
  private fun endTouch() {
    sample?.let { activeSamples.remove(id, it) }
    sample = null
    if (dragging) parent?.requestDisallowInterceptTouchEvent(false)
    else if (tracking) translationY = idleTranslation
    tracking = false
    dragging = false
    if (frameScheduled) removeCallbacks(applyTranslation)
    frameScheduled = false
  }
}
