package expo.modules.androidscrollplaceholder

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class CoverageDiagnosticsTest {
  @Test fun measuresForwardMovementAndReversalWithoutCancellingDistance() {
    val stats = CoverageDiagnostics()
    stats.record(0.0, 0, 100.0, 1000)
    stats.record(20.0, 1, 180.0, 1010)
    stats.record(50.0, 2, 120.0, 1030)
    val result = stats.finish()!!
    assertEquals(3, result["draws"])
    assertEquals(2, result["coverageGapDraws"])
    assertEquals(2, result["skeletonLineDraws"])
    assertEquals(50.0, result["maximumGapDp"])
    assertEquals(140.0, result["distanceDp"])
    assertEquals(8.0, result["peakVelocityDpPerMs"])
    assertEquals(30L, result["durationMs"])
  }

  @Test fun separatesSmallGapsWithoutLinesAndResetsAtTheNextGesture() {
    val stats = CoverageDiagnostics()
    assertNull(stats.finish())
    stats.record(2.0, 0, 50.0, 1000)
    assertEquals(1, stats.finish()!!["coverageGapDraws"])
    assertNull(stats.finish())
    stats.record(0.0, 0, 5000.0, 2000)
    val next = stats.finish()!!
    assertEquals(0, next["coverageGapDraws"])
    assertEquals(0.0, next["distanceDp"])
    assertEquals(0.0, next["peakVelocityDpPerMs"])
  }
}
