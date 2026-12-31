package expo.modules.androidanimatedimage

import org.junit.Assert.*
import org.junit.Test

/** GIFの分割受信、先頭フレームの切り出し、低速回線での残量推定を検証する。 */
class GifPlaybackBufferTest {
  private val header = "GIF89a".toByteArray() + byteArrayOf(1, 0, 1, 0, -128, 0, 0) + ByteArray(6)
  private val image = byteArrayOf(0x2c, 0, 0, 0, 0, 1, 0, 1, 0, -128) +
    ByteArray(6) + byteArrayOf(2, 1, 0x44, 1, 1, 0)
  private fun frame(delay: Int) = byteArrayOf(0x21, -7, 4, 0, delay.toByte(), 0, 0, 0) + image

  @Test fun waitsForBothSixFramesAndOneAndAHalfSeconds() {
    val buffer = AnimatedPlaybackBuffer("gif")
    buffer.write(header)
    repeat(5) { buffer.write(frame(30)) }
    assertFalse(buffer.ready())
    buffer.write(frame(1))
    assertTrue(buffer.ready())
    assertEquals(1520L, buffer.frames.durationMs)

    val fast = AnimatedPlaybackBuffer("gif")
    fast.write(header)
    repeat(14) { fast.write(image) }
    assertFalse(fast.ready())
    fast.write(image)
    assertTrue(fast.ready())
  }

  @Test fun countsOnlyCompleteFramesAcrossEveryByteBoundary() {
    val first = header + byteArrayOf(0x21, -2, 1, 65, 0) + frame(25)
    val bytes = first + frame(40) + byteArrayOf(0x3b)
    assertEquals(first.size, findFirstGifFrameEnd(bytes))
    assertNull(findFirstGifFrameEnd(first.copyOf(first.size - 1)))
    val buffer = AnimatedPlaybackBuffer("gif")
    for (index in bytes.indices) {
      buffer.write(bytes, index, 1)
      assertEquals(when {
        index + 1 < first.size -> 0
        index + 1 < bytes.size - 1 -> 1
        else -> 2
      }, buffer.frames.frameCount)
    }
    assertEquals(650L, buffer.frames.durationMs)
    assertArrayEquals(bytes, buffer.toByteArray())
  }

  @Test fun reservesSixAverageFramesForConcurrentDownload() {
    val buffer = AnimatedPlaybackBuffer("gif")
    buffer.write(header)
    assertEquals(0L, buffer.estimatedTailBytes())
    repeat(10) { buffer.write(frame(25)) }
    // 319バイト・10フレーム。平均を32バイトに切り上げて末尾6フレーム分を残す。
    assertEquals(319, buffer.size())
    assertEquals(192L, buffer.estimatedTailBytes())
  }
}
