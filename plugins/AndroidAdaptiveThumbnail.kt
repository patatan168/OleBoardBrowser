/** デコード時と描画時に同じ比率で、中央の見える範囲を調整する。 */
package expo.modules.image

import kotlin.math.max
import kotlin.math.min

/**
 * Web・iOS側の getAdaptiveThumbnailZoom と同じ倍率を contain の描画倍率に適用する。
 * 元画像の寸法が取れた場合は、縮小後の寸法の端数で切り抜きが変わらないように使う。
 */
internal fun calculateAdaptiveThumbnailScale(
  imageWidth: Float,
  imageHeight: Float,
  frameWidth: Float,
  frameHeight: Float,
  sourceWidth: Float = imageWidth,
  sourceHeight: Float = imageHeight
): Float {
  if (imageWidth <= 0f || imageHeight <= 0f || frameWidth <= 0f || frameHeight <= 0f) return 1f
  val width = if (sourceWidth > 0f && sourceHeight > 0f) sourceWidth.toDouble() else imageWidth.toDouble()
  val height = if (sourceWidth > 0f && sourceHeight > 0f) sourceHeight.toDouble() else imageHeight.toDouble()
  val sourceAspectRatio = width / height
  val frameAspectRatio = frameWidth.toDouble() / frameHeight
  val containScale = min(sourceAspectRatio / frameAspectRatio, frameAspectRatio / sourceAspectRatio)
  val taller = sourceAspectRatio < frameAspectRatio
  val boostStart = if (taller) 0.6 else 1.0
  val boostEnd = if (taller) 0.375 else 0.5
  val difference = ((boostStart - containScale) / (boostStart - boostEnd)).coerceIn(0.0, 1.0)
  val boost = 0.11 * difference * difference * (3 - 2 * difference)
  val boostScale = min(1.0, max(0.5, containScale) * (1 + boost))
  val zoom = max(1.0, boostScale / containScale)
  return (min(frameWidth.toDouble() / imageWidth, frameHeight.toDouble() / imageHeight) * zoom).toFloat()
}
