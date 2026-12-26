package expo.modules.androidscrollplaceholder

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import android.widget.ScrollView
import android.widget.TextView
import com.facebook.react.R as ReactResources
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.views.ExpoView
import kotlin.math.roundToInt
import org.json.JSONObject

/** 仮表示を線ごとのViewへ分割せず、1つの描画面として公開する。 */
class AndroidScrollPlaceholderModule : Module() {
  private val autoScroll = NativeAutoScroll()
  private val mainHandler = Handler(Looper.getMainLooper())

  override fun definition() = ModuleDefinition {
    Name("AndroidScrollPlaceholder")
    Function("driveAutoScroll") { tag: Int, speed: Double, end: Double ->
      mainHandler.post {
        if (speed <= 0) {
          autoScroll.stop(tag)
          return@post
        }
        val scroll = try {
          appContext.findView<View>(tag) as? ScrollView
        } catch (_: RuntimeException) {
          null
        } ?: return@post
        autoScroll.update(scroll, speed, end)
      }
      Unit
    }
    OnDestroy { mainHandler.post { autoScroll.stop() } }
    Constant("supportsTextPreview") { true }
    Constant("supportsPreviewAnchors") { true }
    Constant("supportsScrollCorrection") { true }
    Constant("supportsOwnedThumb") { true }
    Function("takeOwnedThumbTop") { tag: Int, generation: Int ->
      AndroidThreadThumbView.takeTop(tag, generation)
    }
    Constant("supportsMomentumScrollCorrection") { true }
    Constant("supportsMomentumStop") { true }
    Constant("supportsCoverageDiagnostics") { true }
    Constant("supportsMountedCellCoverage") { true }
    Constant("supportsResponseMountedCellCoverage") { true }
    Constant("supportsResponseSurfaceOcclusion") { Build.VERSION.SDK_INT >= 26 }
    Constant("supportsHomeRowMeasurements") { true }
    AsyncFunction("measureHomeRows") { titles: List<String>, width: Double, separator: Double ->
      val context = requireNotNull(appContext.reactContext)
      HomeRowMeasurements.measure(context.assets, titles, width, context.resources.displayMetrics.density.toDouble(), separator)
    }
    View(AndroidScrollPlaceholderView::class) {
      Prop("diagnosticsEnabled") { view: AndroidScrollPlaceholderView, value: Boolean ->
        if (!value) view.finishCoverageDiagnostics("disabled")
        view.diagnosticsEnabled = value
      }
      Prop("scrollCorrection") { view: AndroidScrollPlaceholderView, value: List<Double> ->
        view.scrollCorrection.update(value)
      }
      Prop("stopMomentumSequence") { view: AndroidScrollPlaceholderView, value: Int ->
        view.scrollCorrection.stopMomentum(value.toLong())
      }
      Prop("previewData") { view: AndroidScrollPlaceholderView, value: String ->
        view.textPreview.setData(value)
      }
      Prop("previewGeometry") { view: AndroidScrollPlaceholderView, value: String ->
        view.textPreview.setGeometry(value)
        view.invalidate()
      }
      Prop("textContinuityEnabled") { view: AndroidScrollPlaceholderView, value: Boolean ->
        view.textContinuityEnabled = value
        view.invalidate()
      }
      Prop("coverage") { view: AndroidScrollPlaceholderView, value: List<Double> ->
        view.updateCoverage(value)
      }
      Prop("scrollViewTag") { view: AndroidScrollPlaceholderView, value: Int? ->
        view.scrollViewTag = value
        view.scrollView = null
        view.invalidate()
      }
      Prop("mountedCellContainerTag") { view: AndroidScrollPlaceholderView, value: Int? ->
        view.mountedCellContainerTag = value
        view.mountedCellContainer = null
        view.invalidate()
      }
      Prop("verifyMountedCellCoverage") { view: AndroidScrollPlaceholderView, value: Boolean ->
        view.verifyMountedCellCoverage = value
        view.invalidate()
      }
      Prop("clipResponseSurfaces") { view: AndroidScrollPlaceholderView, value: Boolean ->
        view.clipResponseSurfaces = value
        view.invalidate()
      }
      Prop("gapColor") { view: AndroidScrollPlaceholderView, value: Int ->
        view.backgroundPaint.color = value
        view.invalidate()
      }
      Prop("lineColor") { view: AndroidScrollPlaceholderView, value: Int ->
        view.linePaint.color = value
        view.linePaint.alpha = (Color.alpha(value) * 0.24).roundToInt()
        view.invalidate()
      }
      Prop("skeletonBorderColor") { view: AndroidScrollPlaceholderView, value: Int ->
        view.skeletonBorderPaint.color = value
        view.invalidate()
      }
    }
    View(AndroidThreadThumbView::class) {
      Events("onDragStart", "onDragMove", "onDragEnd")
      Prop("idleTop") { view: AndroidThreadThumbView, top: Double? -> view.updateIdleTop(top) }
    }
  }
}

/** スクロール座標はUIスレッドで受け取り、bitmapを作らずCanvasへ直接描く。 */
class AndroidScrollPlaceholderView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private data class VerifiedViewport(
    val target: View,
    val position: Int,
    val height: Int,
    val coverage: List<Double>,
  )

  private var verifiedViewport: VerifiedViewport? = null

  private val expireVerification = ViewTreeObserver.OnPreDrawListener {
    verifiedViewport = null
    true
  }

  internal val scrollCorrection = NativeScrollCorrection(this, { resolveScrollView() }, { target, position ->
    if (!verifyMountedCellCoverage || mountedCellContainerTag == null) true else {
      val density = resources.displayMetrics.density
      val ready = resolveMountedCoverage(target, density, position / density.toDouble())
      if (ready == null ||
        !isMountedViewportReady(ready, position / density.toDouble(), target.height / density.toDouble(), 1.0 / density)) {
        false
      } else {
        verifiedViewport = VerifiedViewport(target, position, target.height, ready)
        true
      }
    }
  })
  internal val textPreview = NativeTextPreview(this)
  private var coverage: List<Double> = emptyList()
  internal var scrollViewTag: Int? = null
  internal var scrollView: View? = null
  internal var mountedCellContainerTag: Int? = null
  internal var mountedCellContainer: ViewGroup? = null
  internal var verifyMountedCellCoverage = true
  internal var clipResponseSurfaces = false
  internal var textContinuityEnabled = false
  internal var diagnosticsEnabled = false
  private val coverageDiagnostics = CoverageDiagnostics()

  /** 配置通知が同じ範囲を再送した場合は、仮表示の再描画を省く。 */
  internal fun updateCoverage(value: List<Double>) {
    if (coverage == value) return
    coverage = value
    verifiedViewport = null
    invalidate()
  }

  /** 静止・無効化・unmount時だけ数値ログを出し、描画中のログI/Oを避ける。 */
  internal fun finishCoverageDiagnostics(reason: String) {
    val summary = coverageDiagnostics.finish() ?: return
    Log.i("OleScrollCoverage", JSONObject(summary).put("reason", reason).put("scrollViewTag", scrollViewTag).toString())
  }
  private var observedTree: ViewTreeObserver? = null
  private var lastScrollY: Int? = null
  private var placeholderEmpty = false
  private val scrollContinuity = ScrollContinuity()
  private var continuityFrameScheduled = false
  private val continuityFrame = object : Runnable {
    override fun run() {
      continuityFrameScheduled = false
      if (!isAttachedToWindow) return
      val current = resolveScrollView()?.scrollY ?: return
      val remainsActive = scrollContinuity.advanceFrame(current)
      invalidate()
      if (remainsActive) scheduleContinuityFrame()
    }
  }
  private val scrollListener = ViewTreeObserver.OnScrollChangedListener {
    val current = resolveScrollView()?.scrollY
    if (current != lastScrollY) {
      lastScrollY = current
      if (diagnosticsEnabled || textContinuityEnabled) {
        if (current != null) scrollContinuity.observe(current)
        scheduleContinuityFrame()
      } else if (current != null && canReuseEmptyPlaceholder(
          placeholderEmpty, verifyMountedCellCoverage, coverage, current, height, resources.displayMetrics.density,
        )) {
        return@OnScrollChangedListener
      }
      invalidate()
    }
  }

  /** タイマーを使わず、実scrollYが3描画フレーム静止するまで追跡する。 */
  private fun scheduleContinuityFrame() {
    if (continuityFrameScheduled || !isAttachedToWindow) return
    continuityFrameScheduled = true
    postOnAnimation(continuityFrame)
  }

  /** 画面に接続した間だけ監視し、描画直前の実座標を使う。 */
  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    textPreview.prepare()
    // 旧フレームの確認結果は、現在の移動命令を評価する前に破棄する。
    observedTree = viewTreeObserver.also {
      it.addOnPreDrawListener(expireVerification)
      it.addOnScrollChangedListener(scrollListener)
    }
    scrollCorrection.attach()
  }

  override fun onDetachedFromWindow() {
    finishCoverageDiagnostics("detached")
    scrollCorrection.detach()
    observedTree?.takeIf { it.isAlive }?.let {
      it.removeOnPreDrawListener(expireVerification)
      it.removeOnScrollChangedListener(scrollListener)
    }
    observedTree = null
    scrollView = null
    mountedCellContainer = null
    verifiedViewport = null
    lastScrollY = null
    placeholderEmpty = false
    removeCallbacks(continuityFrame)
    continuityFrameScheduled = false
    scrollContinuity.reset()
    textPreview.detach()
    super.onDetachedFromWindow()
  }

  /** Fabricの配置とタグ登録の順序が前後する場合は、次の描画時に再解決する。 */
  private fun resolveScrollView(): View? {
    scrollView?.takeIf { it.isAttachedToWindow }?.let { return it }
    val tag = scrollViewTag ?: return null
    return try {
      appContext.findView<View>(tag)?.also { scrollView = it }
    } catch (_: RuntimeException) {
      null
    }
  }
  internal val backgroundPaint = Paint()
  internal val linePaint = Paint(Paint.ANTI_ALIAS_FLAG)
  internal val skeletonBorderPaint = Paint()

  /** 同じFabric描画で接続したセルの親を取得する。 */
  private fun resolveMountedCellContainer(): ViewGroup? {
    val tag = mountedCellContainerTag ?: return null
    return mountedCellContainer?.takeIf { it.isAttachedToWindow } ?: try {
      appContext.findView<ViewGroup>(tag)?.also { mountedCellContainer = it }
    } catch (_: RuntimeException) {
      null
    }
  }

  /** 同じFabric描画にある実行Viewの位置を読む。未配置セルや別ScrollViewは範囲に含めない。 */
  private fun resolveMountedCoverage(target: View, density: Float, prepareOffset: Double? = null): List<Double>? {
    val container = resolveMountedCellContainer() ?: return null
    var offset = container.y.toDouble()
    var ancestor = container.parent
    while (ancestor is View && ancestor !== target) {
      offset += ancestor.y.toDouble()
      ancestor = ancestor.parent
    }
    if (ancestor !== target) return null
    if (clipResponseSurfaces) {
      // 画面外の実セルは計測と配置に使い、描画はスクロール領域内に制限する。
      if (target is ViewGroup && !target.clipChildren) target.clipChildren = true
      if (!container.clipChildren) container.clipChildren = true
    }
    val tolerance = 1.0 / density
    val viewportOffset = prepareOffset ?: target.scrollY / density.toDouble()
    val viewportHeight = if (prepareOffset == null) height else target.height
    val viewportEnd = viewportOffset + viewportHeight / density.toDouble()
    val ranges = ArrayList<Pair<Double, Double>>(container.childCount)
    for (index in 0 until container.childCount) {
      val cell = container.getChildAt(index)
      if (cell.visibility != View.VISIBLE || cell.alpha <= 0f || cell.width <= 0 || cell.height <= 0) continue
      val top = (offset + cell.y) / density
      val end = top + cell.height / density.toDouble()
      // 直前の表示を保持しているセルでも、今回描く画面に入らなければ文字配置を走査しない。
      if (end < viewportOffset - tolerance || top > viewportEnd + tolerance) continue
      val prepare = prepareOffset != null && top < viewportEnd && end > viewportOffset
      val viewportTopInCell = (viewportOffset - top).toFloat() * density
      val viewportBottomInCell = (viewportEnd - top).toFloat() * density
      if (readyTextCount(cell, prepare, viewportTopInCell, viewportBottomInCell) <= 0) continue
      ranges.add(top to end)
    }
    return mergeMountedCellCoverage(coverage.firstOrNull() ?: container.height / density.toDouble(), ranges, tolerance)
  }

  /** 白背景を共有する実セルがある矩形だけを仮表示の描画から除く。座標は描画中の物理pixel。 */
  private fun clipMountedResponseSurfaces(canvas: Canvas, target: View) {
    val container = resolveMountedCellContainer() ?: return
    var originX = -target.scrollX.toFloat()
    var originY = -target.scrollY.toFloat()
    var parent = container.parent
    while (parent is View && parent !== target) {
      originX += parent.x - parent.scrollX
      originY += parent.y - parent.scrollY
      parent = parent.parent
    }
    if (parent === target) {
      clipSharedResponseSurfaces(canvas, container, originX, originY, 0f, height.toFloat())
    }
  }

  /** セル外寸、既読境界とツリーのインデントを実Viewの座標に合わせて残す。 */
  private fun clipSharedResponseSurfaces(
    canvas: Canvas, view: View, originX: Float, originY: Float, clipTop: Float, clipBottom: Float,
  ) {
    if (view.visibility != View.VISIBLE || view.alpha != 1f || view.width <= 0 || view.height <= 0) return
    val left = originX + view.x
    val top = originY + view.y
    val clippedTop = maxOf(clipTop, top)
    val clippedBottom = minOf(clipBottom, top + view.height)
    if (clippedTop >= clippedBottom || left >= width || left + view.width <= 0f) return
    if (view.getTag(ReactResources.id.view_tag_native_id) == "ole-response-shared-surface") {
      if (Build.VERSION.SDK_INT >= 26) canvas.clipOutRect(left, clippedTop, left + view.width, clippedBottom)
      return
    }
    if (view !is ViewGroup) return
    for (index in 0 until view.childCount) {
      clipSharedResponseSurfaces(
        canvas, view.getChildAt(index), left - view.scrollX, top - view.scrollY, clippedTop, clippedBottom,
      )
    }
  }

  /** 新規TextのNativeレイアウトを外枠と取り違えない。必要な時だけ既存寸法で文字配置を確定する。 */
  private fun readyTextCount(view: View, prepare: Boolean, viewportTop: Float, viewportBottom: Float): Int {
    if (view.visibility != View.VISIBLE || view.alpha <= 0f) return 0
    val prepared = PreparedTextReadiness.count(view)
    if (prepared != PreparedTextReadiness.NOT_PREPARED_TEXT) return prepared
    if (view is TextView) {
      // 日時などの空欄は本文の配置を妨げない。セルには別に配置済みの文字が必要。
      if (view.text.isNullOrEmpty()) return 0
      if (prepare && view.layout == null && view.width > 0 && view.height > 0) {
        view.forceLayout()
        view.measure(View.MeasureSpec.makeMeasureSpec(view.width, View.MeasureSpec.EXACTLY),
          View.MeasureSpec.makeMeasureSpec(view.height, View.MeasureSpec.EXACTLY))
        view.invalidate()
      }
      return if (view.width > 0 && view.height > 0 && view.layout != null) 1 else -1
    }
    if (view !is ViewGroup) return 0
    val pendingBody = prepare && viewportTop < view.height &&
      view.getTag(ReactResources.id.view_tag_native_id) == "ole-response-body-pending"
    var renderedBottom = 0f
    var texts = 0
    for (index in 0 until view.childCount) {
      val child = view.getChildAt(index)
      val childTop = child.y
      val count = readyTextCount(child, prepare, viewportTop - childTop, viewportBottom - childTop)
      if (count < 0) return -1
      texts += count
      if (pendingBody && count > 0) renderedBottom = maxOf(renderedBottom, childTop + child.height)
    }
    // 長文は未描画行の高さを先に確保する。実際の行が画面下端まで届くのを待つ。
    if (pendingBody && renderedBottom + 1f < minOf(view.height.toFloat(), viewportBottom)) return -1
    return texts
  }

  init {
    setWillNotDraw(false)
    importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
  }

  override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
    super.onSizeChanged(w, h, oldw, oldh)
    if (w != oldw) textPreview.prepare()
  }

  override fun onDraw(canvas: Canvas) {
    super.onDraw(canvas)
    placeholderEmpty = false
    val target = resolveScrollView() ?: return
    val density = resources.displayMetrics.density
    if (density <= 0 || width <= 0 || height <= 0) return
    val viewportWidth = width / density
    val viewportHeight = height / density
    val scrollOffset = target.scrollY / density.toDouble()
    val previousVerification = verifiedViewport
    verifiedViewport = null
    // 配置と移動を確認した同じ描画フレームだけ、同じView階層の文字走査を省く。
    val verifiedCoverage = previousVerification?.takeIf {
      canvas.isHardwareAccelerated && verifyMountedCellCoverage && it.target === target &&
        it.position == target.scrollY && it.height == height
    }?.coverage
    val drawCoverage = verifiedCoverage
      ?: (if (verifyMountedCellCoverage) resolveMountedCoverage(target, density) else null)
      ?: coverage
    val viewportReady = isMountedViewportReady(drawCoverage, scrollOffset, viewportHeight.toDouble(), 0.0)
    if (viewportReady && !diagnosticsEnabled && !textContinuityEnabled) {
      placeholderEmpty = true
      return
    }
    var gapDp = 0.0
    var lines = 0
    val checkpoint = canvas.save()
    if (clipResponseSurfaces && !viewportReady) {
      clipMountedResponseSurfaces(canvas, target)
    }
    canvas.scale(density, density)
    canvas.clipRect(0f, 0f, viewportWidth, viewportHeight)
    visitPlaceholderGeometry(
      scrollOffset,
      viewportHeight.toDouble(),
      drawCoverage,
      background = { top, bottom ->
        if (diagnosticsEnabled) gapDp += bottom - top
        canvas.drawRect(0f, top.toFloat(), viewportWidth, bottom.toFloat(), backgroundPaint)
        if (skeletonBorderPaint.color != Color.TRANSPARENT) {
          canvas.drawRect(0f, top.toFloat(), 4f, bottom.toFloat(), skeletonBorderPaint)
        }
      },
      line = { top, patternIndex ->
        if (diagnosticsEnabled) lines++
        val right = viewportWidth * (1f - (18 + patternIndex * 13) / 100f)
        if (right > 12f) canvas.drawRoundRect(12f, top.toFloat(), right, (top + 7).toFloat(), 3f, 3f, linePaint)
      },
    )
    canvas.restoreToCount(checkpoint)
    if (diagnosticsEnabled) {
      if (scrollContinuity.active) {
        coverageDiagnostics.record(gapDp, lines, target.scrollY / density.toDouble(), SystemClock.uptimeMillis())
      } else finishCoverageDiagnostics("idle")
    }
    if (textContinuityEnabled && scrollContinuity.active) {
      textPreview.draw(canvas, target.scrollY / density.toDouble(), 0f, height.toFloat())
    } else {
      visitPlaceholderGeometry(
        target.scrollY / density.toDouble(),
        viewportHeight.toDouble(),
        drawCoverage,
        background = { top, bottom ->
          textPreview.draw(
            canvas,
            target.scrollY / density.toDouble(),
            (top * density).toFloat(),
            (bottom * density).toFloat(),
          )
        },
        line = { _, _ -> },
      )
    }
  }
}
