package expo.modules.androidscrollplaceholder

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class AutoScrollFrameClockTest {
  @Test fun lateFirstFrameUsesDisplayIntervalUntilSamplesArrive() {
    val clock = AutoScrollFrameClock()
    for (hz in listOf(60, 90, 120, 144)) {
      val interval = 1_000_000_000L / hz
      clock.reset(interval)
      val steps = List(12) { clock.advance(if (it == 0) interval * 2 else interval) }
      assertTrue(steps.all { it in interval..(interval + interval / 8) })
      assertEquals(interval * 13, steps.sum())
    }
  }

  @Test fun duplicateTimestampAfterTwoPeriodsOnlyMovesOncePerRealCallback() {
    val clock = AutoScrollFrameClock()
    for (hz in listOf(60, 90, 120, 144)) {
      val interval = 1_000_000_000L / hz
      clock.reset()
      repeat(32) { clock.advance(interval) }
      assertEquals(0L, clock.advance(0L, interval))
      val first = clock.advance(2 * interval)
      val second = clock.advance(0L, interval)
      assertTrue(second > 0)
      assertTrue(kotlin.math.abs(first + second - 2 * interval) < interval / 32)
      assertEquals(0L, clock.advance(0L, interval))
      clock.advance(2 * interval)
      assertEquals(0L, clock.advance(0L, 0L))
      assertTrue(clock.advance(0L, 1_000_000L) > 0L)
      clock.reset()
      assertEquals(0L, clock.advance(0L, interval))
    }
  }

  @Test fun duplicateTimestampCanFollowOneRegularFrameAfterADelay() {
    for (hz in listOf(60, 90, 120, 144)) {
      val clock = AutoScrollFrameClock()
      val interval = 1_000_000_000L / hz
      repeat(32) { clock.advance(interval) }
      val first = clock.advance(2 * interval)
      val second = clock.advance(interval)
      assertEquals(0L, clock.advance(0L, 0L))
      val third = clock.advance(0L, interval)
      assertTrue(third > 0L)
      assertTrue(kotlin.math.abs(first + second + third - 3 * interval) < interval / 16)
      assertEquals(0L, clock.advance(0L, interval))
      clock.advance(interval)
      assertEquals(0L, clock.advance(0L, interval))

      clock.advance(2 * interval)
      repeat(2) { clock.advance(interval) }
      assertEquals(0L, clock.advance(0L, interval))
    }
  }

  @Test fun duplicateDuringStartupUsesOnlyTheRemainingTimeOfTheDelayedFrame() {
    for (hz in listOf(60, 90, 120, 144)) {
      val interval = 1_000_000_000L / hz
      for (lag in 1..2) {
        val clock = AutoScrollFrameClock()
        clock.reset(interval)
        clock.advance(interval)
        var distance = clock.advance(2 * interval)
        if (lag == 2) distance += clock.advance(interval)
        distance += clock.advance(0L, interval)
        assertEquals((lag + 1) * interval, distance)
        assertEquals(interval, clock.advance(interval))
        assertEquals(0L, clock.advance(0L, interval))
        clock.reset(interval)
        assertEquals(0L, clock.advance(0L, interval))
      }
    }
  }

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

  @Test fun lateFramesDuringStartupDoNotJumpStraightToTheMaximumStep() {
    val clock = AutoScrollFrameClock()
    val interval = 1_000_000_000L / 60
    clock.advance(interval)
    val steps = List(8) { clock.advance(2 * interval) }
    assertTrue(steps.zipWithNext().all { (before, after) -> after - before <= 4_000_000L })
    assertEquals(32_000_000L, steps.last())
  }

  @Test fun aSustainedChangeOfRefreshRateDoesNotCapTheNewSpeed() {
    val clock = AutoScrollFrameClock()
    clock.advance(8_000_000L)
    val elapsed = List(10) { clock.advance(16_000_000L) }
    assertEquals(160_000_000L, elapsed.sum())
    assertEquals(16_000_000L, elapsed.last())
  }

  @Test fun alternatingFrameIntervalsMaintainSpeedWithoutAlternatingStepSizes() {
    for (hz in listOf(60, 90, 120)) {
      val clock = AutoScrollFrameClock()
      val interval = 1_000_000_000L / hz
      repeat(8) { clock.advance(interval) }
      val steps = List(120) { clock.advance(if (it % 2 == 0) interval * 2 else interval) }
      val expected = interval + interval / 2
      assertTrue(steps.drop(8).all { it == expected })
      assertTrue(steps.sum() >= interval * 178)
      assertTrue(clock.advance(interval) < expected)
      repeat(24) { clock.advance(interval) }
      assertEquals(interval, clock.advance(interval))
    }
  }

  @Test fun intermittentDelaysDoNotCauseAnAbruptStepWhenThreeFramesAreLate() {
    val clock = AutoScrollFrameClock()
    val interval = 16_000_000L
    repeat(8) { clock.advance(interval) }
    // 交互の遅れの途中で3回連続して遅れ、直後に元の周期へ戻る。
    val steps = List(16) { clock.advance(if (it % 2 == 0) interval * 2 else interval) }
    assertEquals(24_000_000L, steps.last())
    val burst = listOf(2, 2, 2, 1, 2, 1).map { clock.advance(interval * it) }
    val changes = (steps.takeLast(1) + burst).zipWithNext { a, b -> kotlin.math.abs(b - a) }
    assertTrue(changes.all { it <= interval / 3 })
    clock.reset()
    assertEquals(interval, clock.advance(interval))
  }

  @Test fun mixedOneTwoAndThreeFrameIntervalsKeepSpeedAndEvenSteps() {
    val pattern = listOf(1, 2, 1, 2, 1, 3, 1, 2)
    for (hz in listOf(60, 90, 120)) {
      val clock = AutoScrollFrameClock()
      val interval = 1_000_000_000L / hz
      repeat(8) { clock.advance(interval) }
      val steps = List(480) { clock.advance(interval * pattern[it % pattern.size]) }
      val elapsed = interval * pattern.sum() * 60
      assertTrue(steps.sum() in (elapsed - 5 * interval)..elapsed)
      val steady = steps.drop(32)
      assertTrue(steady.max() - steady.min() < interval / 16)
      assertTrue(steps.all { it <= 32_000_000L })
    }
  }

  @Test fun changingDelayFrequencyKeepsSpeedWithoutLargeStepSwings() {
    val clock = AutoScrollFrameClock()
    val interval = 16_000_000L
    repeat(8) { clock.advance(interval) }
    // 8回中5回遅れる区間と3回遅れる区間を交互に繰り返す。
    val pattern = listOf(1, 2, 1, 2, 2, 1, 2, 2, 1, 2, 1, 2, 1, 2, 1, 1)
    repeat(4) { pattern.forEach { clock.advance(interval * it) } }
    val steps = pattern.map { clock.advance(interval * it) }
    assertEquals(interval * pattern.sum(), steps.sum())
    assertEquals(steps.min(), steps.max())

    clock.reset()
    val fresh = AutoScrollFrameClock()
    repeat(2) {
      for (frames in pattern) assertEquals(fresh.advance(interval * frames), clock.advance(interval * frames))
    }
  }

  @Test fun returningFromSustainedDelaysAvoidsASuddenDrop() {
    val clock = AutoScrollFrameClock()
    val interval = 16_000_000L
    repeat(8) { clock.advance(interval) }
    repeat(80) { clock.advance(if (it % 2 == 0) interval * 2 else interval) }
    val recovery = listOf(24_000_000L) + List(24) { clock.advance(interval) }
    assertTrue(recovery.zipWithNext().all { (a, b) -> kotlin.math.abs(a - b) <= interval / 16 })
    assertEquals(interval, recovery.last())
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
