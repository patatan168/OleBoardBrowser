/** 共有キャッシュポリシーを検証し、Android用の規則を生成する。 */
const contract = require("../src/constants/mediaCachePolicy.json");

/** 各キャッシュの既定値と件数が、対応する範囲内にあることを確かめる。 */
function validateCacheSpecification(key, spec, range) {
  if (
    !spec ||
    !Number.isInteger(spec.defaultMb) ||
    spec.defaultMb < 1 ||
    spec.defaultMb > range.maximumMb ||
    typeof spec.label !== "string"
  ) {
    throw new Error(`キャッシュ定義が不正です: ${key}`);
  }
  if (spec.fixed !== undefined && spec.fixed !== true) throw new Error(`固定容量の定義が不正です: ${key}`);
  if (!spec.fixed && (spec.defaultMb < range.minimumMb || spec.defaultMb > range.maximumMb)) {
    throw new Error(`キャッシュ既定値が範囲外です: ${key}`);
  }
  if (spec.maximumEntries !== undefined && (!Number.isInteger(spec.maximumEntries) || spec.maximumEntries <= 0)) {
    throw new Error(`キャッシュ件数が不正です: ${key}`);
  }
}

/** 数値規則と保存先が欠けたポリシーを、ビルド前に検出する。 */
function validateMediaCachePolicy(value) {
  const range = value?.range;
  if (
    !Number.isInteger(range?.minimumMb) ||
    !Number.isInteger(range?.maximumMb) ||
    range.minimumMb < 1 ||
    range.minimumMb > range.maximumMb
  ) {
    throw new Error("キャッシュ容量の範囲が不正です");
  }
  if (!value.storage?.androidPreferencesName || !value.storage?.asyncStorageKey || !value.caches?.imageMb) {
    throw new Error("キャッシュの保存先または種類が不正です");
  }
  for (const [key, spec] of Object.entries(value.caches)) validateCacheSpecification(key, spec, range);
  return value;
}

/** 文字列をKotlinの文字列リテラルへ変換する。 */
function kotlinString(value) {
  return JSON.stringify(value).replace(/\$/g, "\\$");
}

/** TypeScriptと同じ丸め・範囲補正・固定値を持つ、Androidの純粋な規則を生成する。 */
function createNativeMediaCachePolicy(value = contract) {
  const policy = validateMediaCachePolicy(value);
  const entries = Object.entries(policy.caches)
    .map(([key, spec]) => `    ${kotlinString(key)} to Specification(${spec.defaultMb}, ${spec.fixed === true})`)
    .join(",\n");
  return `/** 共有ポリシーから自動生成する容量規則。変更後は npm run cache-policy:generate を実行する。 */
package expo.modules.androidanimatedimage

/** 保存形式を変えず、全種類を同じ規則で正規化する。Android APIには依存しない。 */
object MediaCachePolicy {
  const val PREFERENCES_NAME = ${kotlinString(policy.storage.androidPreferencesName)}
  private const val MINIMUM_MB = ${policy.range.minimumMb}
  private const val MAXIMUM_MB = ${policy.range.maximumMb}
  private data class Specification(val defaultMb: Int, val fixed: Boolean)
  private val specifications = linkedMapOf(
${entries}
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
`;
}

/** SDKのGlide設定用に、同じ範囲補正を使う画像容量のバイト式を生成する。 */
function createImageCacheCapacityExpression(value = contract) {
  const { storage, range, caches } = validateMediaCachePolicy(value);
  return `((context.getSharedPreferences(${kotlinString(storage.androidPreferencesName)}, Context.MODE_PRIVATE)
            .all["imageMb"] as? Number)?.toDouble()?.takeIf { it.isFinite() }
            ?.coerceIn(${range.minimumMb}.0, ${range.maximumMb}.0)
            ?.let { kotlin.math.floor(it + 0.5).toLong() } ?: ${caches.imageMb.defaultMb}L) * 1024L * 1024L`;
}

module.exports = {
  policy: validateMediaCachePolicy(contract),
  validateMediaCachePolicy,
  createNativeMediaCachePolicy,
  createImageCacheCapacityExpression,
};
