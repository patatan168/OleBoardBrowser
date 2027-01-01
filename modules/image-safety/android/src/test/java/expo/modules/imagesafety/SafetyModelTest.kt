package expo.modules.imagesafety

import java.nio.ByteBuffer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertSame
import org.junit.Test

class SafetyModelTest {
  @Test fun modelRemainsIntactWhenFillingInputAndStorageIsReleasedOnce() {
    val storage = ByteBuffer.allocateDirect(3 * 224 * 224 * Float.SIZE_BYTES + 4)
    var releases = 0
    val model = SafetyModel(storage) {
      assertSame(storage, it)
      releases++
    }
    assertEquals(4, model.bytes.remaining())
    model.bytes.putInt(0x11223344).flip()
    SafetyTensorWriter().write(IntArray(224 * 224) { 0xff00ff }, model.input)
    assertEquals(0x11223344, model.bytes.int)
    assertEquals(0, releases)
    model.close()
    model.close()
    assertEquals(1, releases)
  }
}
