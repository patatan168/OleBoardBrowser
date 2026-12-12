package expo.modules.legacytextdecoder

private const val MARKER_BEFORE = ":marker-before"
private const val MARKER_AFTER = ":marker-after"
private const val NORMAL_MARKER = ":normal"

/**
 * 未走査の配置キーをJavaScript版と同じUTF-16順・v2演算で追加する。
 * 既存列の後の改行は呼び出し元が初期状態へ追加してから渡す。
 * @return 追加後の32bit状態2個。文字列の照合IDへの確定はJavaScript側で行う。
 */
internal fun appendThreadLayoutKeysHash(
  keys: List<String>,
  startingIndex: Int,
  initialFirst: Int,
  initialSecond: Int
): List<Int> {
  require(startingIndex in 0..keys.size)
  var first = initialFirst
  var second = initialSecond
  for (index in startingIndex until keys.size) {
    val key = keys[index]
    val suffixLength = when {
      key.endsWith(MARKER_BEFORE) -> MARKER_BEFORE.length
      key.endsWith(MARKER_AFTER) -> MARKER_AFTER.length
      else -> 0
    }
    for (offset in 0 until key.length - suffixLength) {
      val code = key[offset].code
      first = (first xor code) * -1_640_531_535
      second = (second xor code) * 1_597_334_677
    }
    if (suffixLength > 0) {
      for (character in NORMAL_MARKER) {
        first = (first xor character.code) * -1_640_531_535
        second = (second xor character.code) * 1_597_334_677
      }
    }
    if (index + 1 < keys.size) {
      first = (first xor 10) * -1_640_531_535
      second = (second xor 10) * 1_597_334_677
    }
  }
  return listOf(first, second)
}
