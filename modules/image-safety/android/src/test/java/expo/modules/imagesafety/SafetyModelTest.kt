package expo.modules.imagesafety

import java.nio.ByteBuffer
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import org.junit.Assert.assertEquals
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

class SafetyModelTest {
  @Test fun concurrentPredictionsShareOnlyIdenticalInputs() {
    val cache = SafetyPredictionCache<Int>()
    val key = SafetyBuffers().fingerprint(intArrayOf(42))
    val started = CountDownLatch(1)
    val finish = CountDownLatch(1)
    val executor = Executors.newFixedThreadPool(3)
    try {
      val first = executor.submit<Int> {
        cache.getOrRun(key, false) {
          started.countDown()
          assertTrue(finish.await(5, TimeUnit.SECONDS))
          1
        }
      }
      assertTrue(started.await(5, TimeUnit.SECONDS))
      val same = executor.submit<Int> { cache.getOrRun(key.duplicate(), false) { error("duplicate") } }
      val crop = executor.submit<Int> { cache.getOrRun(key, true) { 2 } }
      assertEquals(2, crop.get(3, TimeUnit.SECONDS))
      finish.countDown()
      assertEquals(1, first.get(3, TimeUnit.SECONDS))
      assertEquals(1, same.get(3, TimeUnit.SECONDS))
    } finally {
      finish.countDown()
      executor.shutdownNow()
    }
  }

  @Test fun mappedWeightsStaySeparateFromInputAndBothAreReleasedOnce() {
    val input = ByteBuffer.allocateDirect(3 * 224 * 224 * Float.SIZE_BYTES)
    val weights = ByteBuffer.allocateDirect(4).putInt(0, 0x11223344).asReadOnlyBuffer()
    var mappings = 0
    var buffers = 0
    val model = SafetyModel(input, SafetyMapping(weights) { mappings++ }) { buffers++ }
    SafetyTensorWriter().write(IntArray(224 * 224) { 0xffffff }, model.input)
    assertSame(weights, model.bytes)
    assertEquals(0x11223344, model.bytes.int)
    model.close()
    model.close()
    assertEquals(1, buffers)
    assertEquals(1, mappings)
  }

  @Test fun predictionsDependOnAllPixelsAndCropAndSurviveScratchReuse() {
    val model = SafetyModel(ByteBuffer.allocateDirect(3 * 224 * 224 * Float.SIZE_BYTES + 4)) {}
    val cache = SafetyPredictionCache<Int>()
    val buffers = SafetyBuffers()
    val pixels = IntArray(224 * 224)
    var calls = 0
    fun predict(crop: Boolean = false) = cache.getOrRun(buffers.fingerprint(pixels), crop) {
      SafetyTensorWriter().write(pixels, model.input)
      ++calls
    }
    model.bytes.putInt(0x11223344).flip()
    assertEquals(1, predict())
    assertEquals(2, predict(true))
    assertEquals(1, predict())
    pixels[pixels.lastIndex] = 1
    assertEquals(3, predict())
    pixels.fill(0)
    assertEquals(2, predict(true))
    cache.clear()
    assertEquals(4, predict())
    assertEquals(0x11223344, model.bytes.int)
    model.close()
  }

  @Test fun predictionsEvictLeastRecentlyUsedAndRetryFailures() {
    val cache = SafetyPredictionCache<Int>()
    val buffers = SafetyBuffers()
    fun key(id: Int) = buffers.fingerprint(intArrayOf(id))
    fun predict(id: Int) = cache.getOrRun(key(id), false) { id }
    repeat(64) { predict(it) }
    assertEquals(0, predict(0))
    predict(64)
    assertEquals(0, cache.getOrRun(key(0), false) { -1 })
    val failure = runCatching { cache.getOrRun(key(1), false) { error("failed") } }
    assertEquals(true, failure.isFailure)
    assertEquals(1, predict(1))
  }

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
