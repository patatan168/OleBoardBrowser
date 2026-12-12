package expo.modules.androidanimatedimage

import java.io.ByteArrayInputStream
import java.io.FilterInputStream
import org.junit.Assert.*
import org.junit.Test

/** 実バイト列で形式判定・切断・先頭記録を検証し、Androidや通信には依存しない。 */
class AnimatedImageFormatTest {
  private fun ascii(value: String) = value.toByteArray(Charsets.US_ASCII)
  private fun big(value: Int) = byteArrayOf((value ushr 24).toByte(), (value ushr 16).toByte(), (value ushr 8).toByte(), value.toByte())
  private fun little(value: Int) = big(value).reversedArray()
  private fun detect(bytes: ByteArray) = inspectAnimatedImageFormat(ByteArrayInputStream(bytes))
  private fun gif(frames: Int): ByteArray {
    val frame = byteArrayOf(0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 0x44, 1, 0)
    return ascii("GIF89a") + byteArrayOf(1, 0, 1, 0, 0, 0, 0) + (0 until frames).fold(byteArrayOf()) { bytes, _ -> bytes + frame } + byteArrayOf(0x3b)
  }

  @Test fun requiresTwoCompleteGifFrames() {
    assertNull(detect(gif(1)))
    assertEquals("gif", detect(gif(2)))
    assertNull(detect(gif(2).copyOf(30)))
    assertNull(detect(ascii("<html>not an image</html>")))
  }

  @Test fun checksPngFrameCountBeforeImageData() {
    val signature = byteArrayOf(0x89.toByte(), 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)
    fun control(frames: Int) = big(8) + ascii("acTL") + big(frames) + big(0) + big(0)
    assertEquals("apng", detect(signature + control(2)))
    assertNull(detect(signature + control(1)))
    assertNull(detect(signature + big(0) + ascii("IDAT") + big(0) + control(2)))
    assertNull(detect(signature + big(Int.MAX_VALUE) + ascii("JUNK")))
  }

  @Test fun followsWebpAnimationFlagsAndOddChunkPadding() {
    val header = ascii("RIFF") + little(24) + ascii("WEBP")
    assertEquals("webp", detect(header + ascii("VP8X") + little(1) + byteArrayOf(2, 0)))
    assertNull(detect(header + ascii("VP8X") + little(1) + byteArrayOf(0, 0)))
    assertEquals("webp", detect(header + ascii("JUNK") + little(1) + byteArrayOf(7, 0) + ascii("ANIM") + little(0)))
  }

  @Test fun readsAvifBrandsWithoutTreatingMinorVersionAsABrand() {
    assertEquals("avif", detect(big(20) + ascii("ftypavis") + big(0) + ascii("mif1")))
    assertEquals("avif", detect(big(24) + ascii("ftypavif") + big(0) + ascii("mif1avis")))
    assertNull(detect(big(20) + ascii("ftypavifavis") + ascii("mif1")))
    assertNull(detect(big(24) + ascii("ftypavif") + big(0)))
  }

  @Test fun doesNotAllocateDeclaredAvifPayloadSize() {
    val input = object : FilterInputStream(ByteArrayInputStream(big(256 * 1024 * 1024) + ascii("ftypavif") + big(0))) {
      override fun read(bytes: ByteArray, offset: Int, length: Int): Int {
        assertTrue("ヘッダーの宣言長をそのまま確保しない", bytes.size <= 64)
        return super.read(bytes, offset, length)
      }
    }
    assertNull(inspectAnimatedImageFormat(input))
  }

  @Test fun prefixRecorderBoundsReadsAndRecordsSkippedBytes() {
    val input = PrefixRecordingInputStream(ByteArrayInputStream(ascii("abcdef")), 4)
    assertEquals(2L, input.skip(2))
    val bytes = ByteArray(8)
    assertEquals(2, input.read(bytes, 0, bytes.size))
    assertEquals(0, input.read(bytes, 0, 0))
    assertEquals(-1, input.read())
    assertTrue(input.exceededLimit)
    assertArrayEquals(ascii("abcd"), input.prefix())
  }
}
