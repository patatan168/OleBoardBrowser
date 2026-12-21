package expo.modules.androidscrollplaceholder

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class AutoScrollFrameClockTest {
  @Test fun steadyFramesUseTheirActualDuration() {
    val clock = AutoScrollFrameClock()
    for (hz in listOf(60, 90, 120, 144)) {
      val interval = 1_000_000_000L / hz
      repeat(100) { assertEquals(interval, clock.advance(interval)) }
    }
  }

  @Test fun aSkippedFrameIsRecoveredWithoutDoublingTheStep() {
    for (hz in listOf(60, 90, 120)) {
      val clock = AutoScrollFrameClock()
      val interval = 1_000_000_000L / hz
      clock.advance(interval)
      val steps = List(10) { clock.advance(if (it == 0) interval * 2 else interval) }
      assertTrue(steps.all { it in interval..(interval + interval / 8) })
      assertEquals(interval * 11, steps.sum())
      assertEquals(interval, steps.last())
    }
  }

  @Test fun consecutiveLateFramesDoNotDoubleTheSecondStep() {
    val clock = AutoScrollFrameClock()
    clock.advance(16_000_000L)
    val steps = List(17) { clock.advance(if (it < 2) 32_000_000L else 16_000_000L) }
    assertTrue(steps.all { it in 16_000_000L..18_000_000L })
    assertEquals(304_000_000L, steps.sum())
    assertEquals(16_000_000L, steps.last())
  }

  @Test fun aSustainedChangeOfRefreshRateDoesNotCapTheNewSpeed() {
    val clock = AutoScrollFrameClock()
    clock.advance(8_000_000L)
    val elapsed = List(10) { clock.advance(16_000_000L) }
    assertEquals(160_000_000L, elapsed.sum())
    assertEquals(16_000_000L, elapsed.last())
  }

  @Test fun suspensionCannotAccumulateAnUnboundedJump() {
    val clock = AutoScrollFrameClock()
    clock.advance(8_000_000L)
    assertEquals(9_000_000L, clock.advance(1_000_000_000L))
    assertEquals(0L, clock.advance(0L))
    assertEquals(0L, clock.advance(-1L))
    assertEquals(71_000_000L, List(8) { clock.advance(8_000_000L) }.sum())
    assertEquals(8_000_000L, clock.advance(8_000_000L))
  }

  @Test fun stoppingOrChangingSpeedDropsPendingTime() {
    val clock = AutoScrollFrameClock()
    clock.advance(10_000_000L)
    clock.advance(20_000_000L)
    clock.reset()
    assertEquals(16_000_000L, clock.advance(16_000_000L))
  }
}
