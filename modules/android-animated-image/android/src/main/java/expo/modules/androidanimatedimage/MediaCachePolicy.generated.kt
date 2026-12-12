/** 共有ポリシーから自動生成する容量規則。変更後は npm run cache-policy:generate を実行する。 */
package expo.modules.androidanimatedimage

/** 保存形式を変えず、全種類を同じ規則で正規化する。Android APIには依存しない。 */
object MediaCachePolicy {
  const val PREFERENCES_NAME = "MediaCacheLimits"
  private const val MINIMUM_MB = 200
  private const val MAXIMUM_MB = 8192
  private data class Specification(val defaultMb: Int, val fixed: Boolean)
  private val specifications = linkedMapOf(
    "imageMb" to Specification(300, false),
    "videoMb" to Specification(600, false),
    "animatedOriginalMb" to Specification(400, false),
    "videoThumbnailMb" to Specification(64, true)
  )

  /** 欠損・非数値・非有限値は既定値へ戻し、有限の数値だけを整数MBへ補正する。 */
  fun normalize(values: Map<String, *>): Map<String, Int> = specifications.mapValues { (key, spec) ->
    normalizeValue(values[key], spec)
  }

  private fun normalizeValue(raw: Any?, spec: Specification): Int {
    if (spec.fixed) return spec.defaultMb
    val value = (raw as? Number)?.toDouble() ?: return spec.defaultMb
    if (!value.isFinite()) return spec.defaultMb
    val clamped = value.coerceIn(MINIMUM_MB.toDouble(), MAXIMUM_MB.toDouble())
    return kotlin.math.floor(clamped + 0.5).toInt()
  }
}
