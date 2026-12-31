package expo.modules.androidanimatedimage

import org.junit.Assert.*
import org.junit.Test
import java.nio.ByteBuffer

/** 各形式で同じ長さの6枚を1バイトずつ渡し、最後の1バイトが届くまで開始しないことを確認する。 */
class AnimatedPlaybackBufferTest {
  private fun int(value: Int) = ByteBuffer.allocate(4).putInt(value).array()
  private fun box(tag: String, data: ByteArray) = int(data.size + 8) + tag.toByteArray() + data
  private fun png(tag: String, data: ByteArray) = int(data.size) + tag.toByteArray() + data + int(0)

  private fun verify(type: String, bytes: ByteArray) {
    val buffer = AnimatedPlaybackBuffer(type)
    for (index in bytes.indices) {
      assertFalse(buffer.ready())
      buffer.write(bytes, index, 1)
    }
    assertTrue(buffer.ready())
    assertEquals(6, buffer.frames.frameCount)
    assertEquals(1500L, buffer.frames.durationMs)
    assertEquals((bytes.size + 5L) / 6 * 6, buffer.estimatedTailBytes())
  }

  @Test fun apngCombinesDataChunksAndUsesDefaultDenominator() {
    var bytes = byteArrayOf(-119, 80, 78, 71, 13, 10, 26, 10)
    repeat(6) {
      bytes += png("fcTL", ByteArray(26).apply { this[21] = 25 })
      val data = png(if (it == 0) "IDAT" else "fdAT", ByteArray(5))
      bytes += data + data
    }
    verify("apng", bytes + png("IEND", ByteArray(0)))
  }

  @Test fun webpAccountsForPaddingAndNetworkSpeed() {
    val frame = "ANMF".toByteArray() + int(17).reversedArray() + ByteArray(18).apply { this[12] = -6 }
    val header = "RIFF".toByteArray() + int(4 + frame.size * 6).reversedArray() + "WEBP".toByteArray()
    var bytes = header
    repeat(6) { bytes += frame }
    verify("webp", bytes)
    val buffer = AnimatedPlaybackBuffer("webp")
    buffer.write(bytes)
    buffer.write(ByteArray(65536))
    assertTrue(buffer.shouldPrebuffer(buffer.size(), 2000, false))
    assertFalse(buffer.shouldPrebuffer(buffer.size(), 500, false))
    assertFalse(buffer.shouldPrebuffer(buffer.size(), 2000, true))
  }

  @Test fun avifCountsOnlyReceivedSamples() {
    val ftyp = box("ftyp", "avis".toByteArray() + int(0))
    val header = box("mdhd", ByteArray(12) + int(1000))
    fun movie(offset: Int): ByteArray {
      val table = box("stsz", int(0) + int(4) + int(6)) +
        box("stsc", int(0) + int(1) + int(1) + int(6) + int(1)) +
        box("stts", int(0) + int(1) + int(6) + int(250)) +
        box("stco", int(0) + int(1) + int(offset))
      return box("moov", box("trak", box("mdia", header + box("minf", box("stbl", table)))))
    }
    verify("avif", ftyp + movie(ftyp.size + movie(0).size + 8) + box("mdat", ByteArray(24)))
  }
}
