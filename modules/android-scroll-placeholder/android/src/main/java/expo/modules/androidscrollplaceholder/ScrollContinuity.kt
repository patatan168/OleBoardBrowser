package expo.modules.androidscrollplaceholder

/** native scrollが動いた後、指定フレーム数静止するまで継続表示を維持する。 */
internal class ScrollContinuity(private val stableFrameThreshold: Int = 3) {
  var active = false
    private set
  private var lastOffset: Int? = null
  private var stableFrames = 0

  /** 新しいscrollYを記録し、移動があれば継続表示を開始する。 */
  fun observe(offset: Int): Boolean {
    if (lastOffset == offset) return false
    lastOffset = offset
    stableFrames = 0
    val changed = !active
    active = true
    return changed
  }

  /** 描画フレーム時点のscrollYを照合し、静止が続いたら継続表示を終了する。 */
  fun advanceFrame(offset: Int): Boolean {
    if (!active) return false
    if (lastOffset != offset) {
      lastOffset = offset
      stableFrames = 0
      return true
    }
    stableFrames += 1
    if (stableFrames >= stableFrameThreshold.coerceAtLeast(1)) active = false
    return active
  }

  /** Viewを離れる際にフレーム状態を破棄する。 */
  fun reset() {
    active = false
    lastOffset = null
    stableFrames = 0
  }
}
