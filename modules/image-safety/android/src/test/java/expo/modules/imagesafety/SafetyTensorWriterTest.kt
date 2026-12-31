package expo.modules.imagesafety

import java.nio.ByteBuffer
import java.nio.ByteOrder
import org.junit.Assert.assertEquals
import org.junit.Test

class SafetyTensorWriterTest {
  @Test fun overwritesAllChannelsWhenSwitchingFramesAndCrops() {
    val writer = SafetyTensorWriter()
    val means = floatArrayOf(0.485f, 0.456f, 0.406f)
    val deviations = floatArrayOf(0.229f, 0.224f, 0.225f)
    val size = 224 * 224
    val target = ByteBuffer.allocateDirect(3 * size * Float.SIZE_BYTES)
      .order(ByteOrder.nativeOrder()).asFloatBuffer()

    for (seed in listOf(17, 53)) {
      val pixels = IntArray(size) { ((it * 0x010101) + seed) or 0xff000000.toInt() }
      writer.write(pixels, target)
      assertEquals(3 * size, target.remaining())
      for (channel in 0..2) {
        val shift = 16 - channel * 8
        for (pixel in pixels) {
          val value = (pixel ushr shift and 255) / 255f
          assertEquals((value - means[channel]) / deviations[channel], target.get(), 0f)
        }
      }
    }
  }
}
