package expo.modules.imagesafety

import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.security.MessageDigest
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertSame
import org.junit.Test

class SafetyBuffersTest {
  @Test fun fingerprintMatchesWholeTensorIncludingPartialLastBlock() {
    val buffers = SafetyBuffers()
    val other = SafetyBuffers()
    val pixels = IntArray(224 * 224) { it * 1234567 }
    val bytes = ByteBuffer.allocate(pixels.size * Int.SIZE_BYTES).order(ByteOrder.nativeOrder())
    bytes.asIntBuffer().put(pixels)
    val expected = MessageDigest.getInstance("SHA-256").digest(bytes.array())
    val first = buffers.fingerprint(pixels)
    buffers.reset()
    buffers.fingerprint(intArrayOf(42))
    assertArrayEquals(expected, first.array())
    assertEquals(first, buffers.fingerprint(pixels))
    assertEquals(first, other.fingerprint(pixels))
  }

  @Test fun keepsAllThreeFramesAndCropsSeparateAndReusesThemOnTheNextRequest() {
    val buffers = SafetyBuffers()
    val frames = List(6) { index -> buffers.take().also { it.fill(index) } }
    buffers.reset()
    frames.forEachIndexed { index, pixels ->
      assertEquals(224 * 224, pixels.size)
      assertEquals(index, pixels.first())
      assertEquals(index, pixels.last())
      assertSame(pixels, buffers.take())
    }
  }
}
