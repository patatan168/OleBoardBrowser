package expo.modules.androidscrollplaceholder

import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.roundToInt
import kotlin.math.sign

/** ScrollViewの整数座標に合わせて移動幅を丸め、端数による毎フレームの揺れを抑える。 */
internal class AutoScrollPixelStep {
  private var remainder = 0.0
  private var previous = 0
  private var timingError = 0.0

  fun reset() {
    remainder = 0.0
    previous = 0
    timingError = 0.0
  }

  /**
   * 低速では通常の四捨五入を使い、散発的な遅れの補正中は端数の補正をまとめる。
   * @param distance 平滑化した時間に対応する移動幅（px）。
   * @param elapsedDistance 実際の描画間隔に対応する移動幅（px）。停止時間は呼び出し側で制限する。
   * @param delayRatio 遅れの補正量（通常0、最大1）。
   */
  fun advance(distance: Double, elapsedDistance: Double = distance, delayRatio: Double = 0.0): Int {
    if (distance <= 0.0) return 0
    // 経過時間どおりの移動幅と平滑化後の差を減衰させながら追う。長い停止は1回分まで。
    timingError = (timingError * 7 / 8 + elapsedDistance - distance).coerceIn(-distance, distance)
    val available = distance + remainder
    // 移動幅が急減しても前回の丸め過ぎで停止しないよう、1px以上進めるフレームは最低1px進む。
    val step = if (previous == 0 || distance < 4.0) {
      available.roundToInt().coerceAtLeast(if (distance >= 1.0) 1 else 0)
    } else {
      val normal = minOf(distance / 8, 5.0)
      val tolerance = normal + (minOf(distance / 3, 10.0) - normal) * delayRatio
      // 小さな揺れでは前回の幅を維持する。時間差は丸め方だけに反映し、移動距離に二重加算しない。
      val delta = distance - previous + remainder / (8 + 8 * delayRatio) + timingError / 16
      // 通常は1pxずつ変え、差が大きいときは2pxまで許す。累積位置の上限を優先する。
      val adjustment = when {
        abs(delta) < 2.75 - 0.75 * delayRatio -> 0
        abs(delta) < 7 -> delta.sign.toInt()
        else -> 2 * delta.sign.toInt()
      }
      (previous + adjustment).coerceIn(
        ceil(available - tolerance).toInt().coerceAtLeast(1),
        floor(available + tolerance).toInt().coerceAtLeast(1),
      )
    }
    remainder = available - step
    previous = step
    return step
  }
}
