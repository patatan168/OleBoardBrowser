package expo.modules.imagesafety

import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class PendingInspectionsTest {
  @Test fun onlyOverlappingRequestsWithTheSameKeyShareWork() {
    val pending = PendingInspections<Pair<String, Boolean?>>()
    val key = "file" to true
    val start = CountDownLatch(1)
    val resume = CountDownLatch(1)
    val executor = Executors.newSingleThreadExecutor()
    val expected = mapOf("gore" to 0.9)
    try {
      val first = executor.submit<Map<String, Double>> {
        pending.submit(key) {
          start.countDown()
          check(resume.await(5, TimeUnit.SECONDS))
          expected
        }.get()
      }
      assertTrue(start.await(5, TimeUnit.SECONDS))
      assertEquals(emptyMap<String, Double>(), pending.submit("file" to false) { emptyMap() }.get())
      assertEquals(emptyMap<String, Double>(), pending.submit("changed" to true) { emptyMap() }.get())
      val second = pending.submit(key) { error("duplicate inference") }
      assertTrue(!second.isDone)
      resume.countDown()
      assertEquals(expected, first.get(5, TimeUnit.SECONDS))
      assertEquals(expected, second.get(5, TimeUnit.SECONDS))
      assertEquals(emptyMap<String, Double>(), pending.submit(key) { emptyMap() }.get())
    } finally {
      resume.countDown()
      executor.shutdownNow()
    }
  }

  @Test fun failureDoesNotBlockRetry() {
    val pending = PendingInspections<String>()
    assertTrue(runCatching { pending.submit("x") { error("failed") } }.isFailure)
    assertEquals(emptyMap<String, Double>(), pending.submit("x") { emptyMap() }.get())
  }
}
