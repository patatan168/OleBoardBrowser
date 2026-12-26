package expo.modules.androidscrollplaceholder

import kotlin.math.abs
import kotlin.math.roundToInt
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class AutoScrollPixelStepTest {
  @Test fun slowScrollingGroupsFractionalPixelsWithoutPauses() {
    for (hz in listOf(60, 90, 120, 144)) {
      val pixels = AutoScrollPixelStep()
      val distance = 120.0 * 2.625 / hz
      val steps = List(hz * 10) { pixels.advance(distance) }
      assertTrue(steps.all { it > 0 })
      assertTrue(steps.zipWithNext().count { (a, b) -> a != b } <= steps.size / 4)
      assertTrue(abs(steps.sum() - 3150) <= 2)
    }
  }

  @Test fun fractionalStepsChangeLessOftenWhileKeepingTheSelectedSpeed() {
    for (hz in listOf(60, 90, 120, 144)) {
      val pixels = AutoScrollPixelStep()
      val distance = 600.0 * 2.625 / hz
      val steps = List(hz * 10) { pixels.advance(distance) }
      val baseline = steps.indices.map { ((it + 1) * distance).roundToInt() - (it * distance).roundToInt() }
      assertTrue(steps.zipWithNext().count { (a, b) -> a != b } < baseline.zipWithNext().count { (a, b) -> a != b })
      assertTrue(abs(steps.sum() - 15750) <= 5)
    }
  }

  @Test fun steadySixtyHertzLimitsWidthChangesWithoutDroppingFrames() {
    val pixels = AutoScrollPixelStep()
    val steps = List(600) { pixels.advance(600.0 * 2.625 / 60) }
    assertTrue(steps.all { it in 26..27 })
    assertTrue(steps.zipWithNext().count { (a, b) -> a != b } <= 30)
    assertTrue(abs(steps.sum() - 15750) <= 5)
  }

  @Test fun uniformFrameIntervalsKeepTheOriginalRoundingAccuracy() {
    for (hz in listOf(60, 90, 120, 144)) {
      val clock = AutoScrollFrameClock()
      val pixels = AutoScrollPixelStep()
      val baseline = AutoScrollPixelStep()
      val interval = 1_000_000_000L / hz
      val scale = 600.0 * 2.625 / 1e9
      repeat(hz * 10) {
        val distance = clock.advance(interval) * scale
        assertEquals(baseline.advance(interval * scale), pixels.advance(distance, interval * scale, clock.delayRatio))
      }
    }
  }

  @Test fun smallFluctuationsKeepStepsStableWithoutLosingDistance() {
    val pixels = AutoScrollPixelStep()
    val steps = List(160) { i ->
      if (i % 2 == 0) pixels.advance(39.0, 26.25) else pixels.advance(40.0, 52.5)
    }
    assertTrue(steps.all { it in 39..40 })
    assertTrue(steps.zipWithNext().count { (a, b) -> a != b } < 20)
    assertTrue(abs(steps.sum() - 160 * 39.5) <= 5)

    pixels.reset()
    val fresh = AutoScrollPixelStep()
    repeat(32) { assertEquals(fresh.advance(39.5, 52.5), pixels.advance(39.5, 52.5)) }
  }

  @Test fun gradualIntervalChangesKeepPositionErrorBounded() {
    val pixels = AutoScrollPixelStep()
    val distances = listOf(26.25, 26.5, 27.75, 28.25, 29.0, 28.0, 27.5)
    var error = 0.0
    repeat(1000) {
      val distance = distances[it % distances.size]
      val step = pixels.advance(distance)
      error += distance - step
      assertTrue(step > 0)
      assertTrue(abs(error) <= minOf(distance / 6, 5.0))
    }
  }

  private fun rollingSpeedError(steps: List<Int>, durations: List<Long>, density: Double, speed: Double): Double {
    // 各フレームを起点に、直後の16回で実際に進んだ距離と経過時間から速度を求める。
    val errors = (0..steps.size - 16).map { start ->
      val seconds = durations.subList(start, start + 16).sum() / 1e9
      steps.subList(start, start + 16).sum() / density / seconds - speed
    }
    return kotlin.math.sqrt(errors.map { it * it }.average())
  }

  @Test fun rollingSixteenFrameSpeedTracksTheTargetUnderUnevenLoad() {
    val clock = AutoScrollFrameClock()
    val pixels = AutoScrollPixelStep()
    val intervals = listOf(
      1, 2, 1, 1, 2, 2, 1, 2, 1, 2, 2, 1, 2, 1, 1, 2,
      2, 1, 1, 1, 2, 2, 2, 1, 2, 2, 1, 2, 1, 2, 1, 1,
    )
    val density = 2.625
    val speed = 600.0
    val durations = List(640) { 16_666_666L * intervals[it % intervals.size] }
    val scale = density * speed / 1e9
    val steps = durations.map { pixels.advance(clock.advance(it) * scale, it * scale, clock.delayRatio) }
    val rms = rollingSpeedError(steps, durations, density, speed)
    assertTrue("16-frame speed error: $rms dp/s", rms < 17.0)
    val changes = steps.zipWithNext { a, b -> abs(a - b) }
    assertTrue(steps.all { it > 0 })
    assertTrue(changes.average() < 0.15)
    assertTrue(changes.count { it > 0 } <= changes.size / 10)
  }

  @Test fun intermittentLateFramesAvoidRepeatedAccelerationAndBraking() {
    val clock = AutoScrollFrameClock()
    val pixels = AutoScrollPixelStep()
    val scale = 600.0 * 2.625 / 1e9
    // リンクや画像を含む行の出入りで散発的に1周期遅れ、通常の描画に戻る。
    val durations = List(600) { if (it % 40 in listOf(20, 29)) 33_333_332L else 16_666_666L }
    val steps = durations.map { pixels.advance(clock.advance(it) * scale, it * scale, clock.delayRatio) }
    val changes = steps.zipWithNext { a, b -> abs(a - b) }
    assertTrue(steps.all { it > 0 })
    assertTrue("changes: ${changes.count { it > 0 }}", changes.count { it > 0 } <= steps.size / 16)
    val rms = rollingSpeedError(steps, durations, 2.625, 600.0)
    assertTrue("16-frame speed error: $rms dp/s", rms < 30.3)
    assertTrue(changes.all { it <= 1 })
    assertTrue(abs(steps.sum() - durations.sum() * scale) < 2 * 26.25)
  }

  @Test fun recurringImageRowsKeepStableStepsAfterWarmup() {
    val clock = AutoScrollFrameClock()
    val pixels = AutoScrollPixelStep()
    val interval = 16_666_666L
    val scale = 600.0 * 2.625 / 1e9
    // 通常周期が確定した後に画像の出入りで4回に1回遅れ、再び通常周期に戻る。
    val durations = List(640) { if (it in 64..447 && it % 4 == 0) interval * 2 else interval }
    val steps = durations.map { pixels.advance(clock.advance(it) * scale, it * scale, clock.delayRatio) }
    val changes = steps.zipWithNext { a, b -> abs(a - b) }
    assertTrue(steps.all { it > 0 })
    assertTrue("peak: ${changes.max()}", changes.max() <= 1)
    assertTrue("changes: ${changes.count { it > 0 }}", changes.count { it > 0 } <= steps.size / 10)
    assertTrue(abs(steps.sum() - durations.sum() * scale) < 26.25)
  }

  @Test fun sharpIntervalChangesNeverOverrideTheOnePixelLimit() {
    val pixels = AutoScrollPixelStep()
    val distances = listOf(26.25, 30.5, 37.75, 45.25, 48.0, 38.0, 31.5)
    val steps = List(1000) { pixels.advance(distances[it % distances.size]) }
    assertTrue(steps.all { it > 0 })
    assertTrue(steps.zipWithNext().all { (a, b) -> abs(a - b) <= 1 })
    // 急変の終了後に未消化の移動量が残って加速しない。
    val recovery = List(40) { pixels.advance(26.0) }
    assertTrue((steps.takeLast(1) + recovery).zipWithNext().all { (a, b) -> abs(a - b) <= 1 })
    assertTrue(recovery.takeLast(16).all { it == 26 })
    pixels.reset()
    assertEquals(48, pixels.advance(48.0))
  }

  @Test fun roundingDebtNeverStopsAFullPixelFrame() {
    val pixels = AutoScrollPixelStep()
    // 端数を切り上げた直後に描画間隔が短くなっても、補正のために停止しない。
    repeat(4) { assertEquals(27, pixels.advance(26.75)) }
    assertEquals(1, pixels.advance(1.0))
    assertEquals(1, pixels.advance(2.0))
    assertEquals(2, pixels.advance(2.0))
  }

  @Test fun slowMotionKeepsSubpixelProgressAndResetClearsHistory() {
    val pixels = AutoScrollPixelStep()
    repeat(10) { pixels.advance(26.25) }
    pixels.reset()
    var position = 0
    repeat(100) {
      position += pixels.advance(0.375)
      assertEquals(((it + 1) * 0.375).roundToInt(), position)
      assertEquals(0, pixels.advance(0.0))
    }
  }
}
