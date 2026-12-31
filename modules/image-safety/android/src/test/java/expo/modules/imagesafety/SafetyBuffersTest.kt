package expo.modules.imagesafety

import org.junit.Assert.assertEquals
import org.junit.Assert.assertSame
import org.junit.Test

class SafetyBuffersTest {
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
