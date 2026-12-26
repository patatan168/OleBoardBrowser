package expo.modules.androidscrollplaceholder

import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.roundToInt

/** ScrollViewの整数座標に合わせて移動幅を丸め、端数による毎フレームの揺れを抑える。 */
internal class AutoScrollPixelStep {
  private var remainder = 0.0
  private var previous = -1
  private var timingError = 0.0

  fun reset() {
    remainder = 0.0
    previous = -1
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
    val target = if (previous < 0 || distance < 2.0) {
      available.roundToInt().coerceAtLeast(if (distance >= 1.0) 1 else 0)
    } else {
      // 16回のうち端数fに応じて切り上げを連続させると、位置の振れ幅は16f(1-f)。
      // その半分を目安にし、低速でも上限と下限の間に必ず整数を残す。
      val fraction = distance - floor(distance)
      val normal = maxOf(0.5, minOf(distance / 6, 5.0), minOf(distance / 2, 8 * fraction * (1 - fraction)))
      val tolerance = normal + (maxOf(normal, minOf(distance * 0.75, 20.0)) - normal) * delayRatio
      // 小さな揺れでは前回の幅を維持する。時間差は丸め方だけに反映し、移動距離に二重加算しない。
      // 遅れを分散している間は、微小な加減速を避けつつ大きな時間差には早く追従する。
      val delta = distance - previous + remainder / (8 + 8 * delayRatio) + timingError / (16 - 4 * delayRatio)
      // 小さな補正はまとめ、目標の位置が許容幅に収まるように丸める。
      val adjustment = when {
        abs(delta) < 2.25 + 0.25 * delayRatio -> 0
        delta > 0 -> 1
        else -> -1
      }
      (previous + adjustment).coerceIn(
        ceil(available - tolerance).toInt().coerceAtLeast(1),
        floor(available + tolerance).toInt().coerceAtLeast(1),
      )
    }
    // 位置の補正で目標が跳ねても、通常走行中の移動幅の変化は最大1pxに制限する。
    // 1px以下の低速に切り替わったときは、直前の高速移動を引きずらない。
    val step = when {
      distance <= 1.0 -> target.coerceAtMost(1)
      previous < 0 -> target
      else -> target.coerceIn(previous - 1, previous + 1)
    }
    // 補正の繰越を制限し、負荷が戻った後の追い付きや反動を避ける。
    remainder = if (target == step) available - step else (available - step).coerceIn(-10.0, 10.0)
    previous = step
    return step
  }
}
