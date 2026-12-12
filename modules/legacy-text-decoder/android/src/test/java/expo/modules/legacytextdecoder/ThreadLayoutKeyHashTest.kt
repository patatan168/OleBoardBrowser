package expo.modules.legacytextdecoder

import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class ThreadLayoutKeyHashTest {
  @Test
  fun matchesExistingJavaScriptGoldenState() {
    assertEquals(
      listOf(-884930157, 1885214807),
      appendThreadLayoutKeysHash(
        listOf("context:a:marker-before", "context:b:normal", "context:c:marker-after"),
        0, -559038737, 1103547991
      )
    )
  }

  @Test
  fun preservesAllKeysAndUtf16CodeUnits() {
    val keys = (0 until 4000).map { index ->
      when (index % 4) {
        0 -> "v2-context:v2-hash:$index:marker-before"
        1 -> "日本語😀\uD800:$index:marker-after"
        2 -> "key:$index:marker-before:0"
        else -> "key:$index:normal"
      }
    }
    assertEquals(referenceState(keys), appendThreadLayoutKeysHash(keys, 0, -559038737, 1103547991))
  }

  @Test
  fun appendsOnlyTheUnprocessedSuffix() {
    val prefix = (0 until 1000).map { "key:$it:normal" }
    val keys = prefix + (1000 until 1600).map { "key:$it:marker-after" }
    val previous = appendThreadLayoutKeysHash(prefix, 0, -559038737, 1103547991)
    val first = (previous[0] xor 10) * -1640531535
    val second = (previous[1] xor 10) * 1597334677
    assertEquals(referenceState(keys), appendThreadLayoutKeysHash(keys, prefix.size, first, second))
  }

  @Test
  fun preservesTheSeedForEmptyOrFullyProcessedKeys() {
    assertEquals(listOf(-1, 17), appendThreadLayoutKeysHash(emptyList(), 0, -1, 17))
    assertEquals(listOf(-1, 17), appendThreadLayoutKeysHash(listOf("key"), 1, -1, 17))
  }

  @Test
  fun rejectsInvalidRanges() {
    assertThrows(IllegalArgumentException::class.java) { appendThreadLayoutKeysHash(emptyList(), -1, 0, 0) }
    assertThrows(IllegalArgumentException::class.java) { appendThreadLayoutKeysHash(emptyList(), 1, 0, 0) }
  }

  /** 独立した連結文字列で、従来のUTF-16逐次ハッシュと比較する。 */
  private fun referenceState(keys: List<String>): List<Int> {
    val text = keys.joinToString("\n") { it.replace(Regex(":marker-(before|after)$"), ":normal") }
    var first = -559038737
    var second = 1103547991
    for (character in text) {
      first = (first xor character.code) * -1640531535
      second = (second xor character.code) * 1597334677
    }
    return listOf(first, second)
  }
}
