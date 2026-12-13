package expo.modules.legacytextdecoder

import java.nio.charset.Charset
import java.util.Random
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class LegacyTextCodecTest {
  @Test
  fun preservesAdjacentCp932CharactersAcrossFcBoundary() {
    val bytes = byteArrayOf(0x81.toByte(), -4, -4, 0x40, -4, -4, 0x8b.toByte(), -4, -4, 0x40)
    assertEquals("◯髜屈髜", decodeLegacyBytes(bytes, "Shift_JIS"))
  }

  @Test fun preservesBomInsideLaterChunks() {
    val bytes = "\uFEFF本文😀\n".toByteArray(Charsets.UTF_8)
    assertEquals("本文😀\n", decodeDatTextChunk(bytes, "Shift_JIS", false, true).text)
    assertEquals("\uFEFF本文😀\n", decodeDatTextChunk(bytes, "Shift_JIS", false, false).text)
  }

  @Test fun forcesLegacyAfterUtf8DetectionChanges() {
    val utf8 = "あ\n".toByteArray(Charsets.UTF_8)
    assertTrue(decodeDatTextChunk(utf8, "Shift_JIS", false, false).utf8)
    val forced = decodeDatTextChunk(utf8, "Shift_JIS", true, false)
    assertFalse(forced.utf8)
    assertEquals(String(utf8, Charset.forName("Windows-31J")), forced.text)
  }

  @Test fun preservesLegacyCharsetsAndInvalidCp932PairRule() {
    for (encoding in listOf("EUC-JP", "Shift_JIS")) {
      val charset = Charset.forName(if (encoding == "EUC-JP") "EUC-JP" else "Windows-31J")
      val bytes = "日本語\r\n".toByteArray(charset)
      val decoded = decodeDatTextChunk(bytes, encoding, false, true)
      assertFalse(decoded.utf8)
      assertEquals("日本語\r\n", decoded.text)
    }
    assertEquals("a\nb", decodeDatTextChunk(byteArrayOf(97, -4, -4, 10, 98), "Shift_JIS", true, false).text)
  }
  @Test fun shiftJisLfBoundariesPreserveMalformedBytes() {
    val random = Random(1729)
    repeat(5000) {
      val bytes = ByteArray(2 + random.nextInt(12))
      random.nextBytes(bytes)
      val end = 1 + random.nextInt(bytes.size - 1)
      bytes[end - 1] = 10
      val whole = decodeLegacyBytes(bytes, "Shift_JIS")
      val split = decodeLegacyBytes(bytes.copyOfRange(0, end), "Shift_JIS") +
        decodeLegacyBytes(bytes.copyOfRange(end, bytes.size), "Shift_JIS")
      assertEquals(whole, split)
    }
  }
}
