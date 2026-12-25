package expo.modules.androidscrollplaceholder

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class MountedCellCoverageTest {
  @Test fun waitsForTheWholeViewportAndDoesNotJoinSeparateReadyCells() {
    assertFalse(isMountedViewportReady(listOf(500.0, 0.0, 100.0, 200.0, 400.0), 80.0, 150.0, 0.4))
    assertTrue(isMountedViewportReady(listOf(500.0, 0.0, 300.0), 80.0, 150.0, 0.4))
    assertFalse(isMountedViewportReady(listOf(500.0), 80.0, 150.0, 0.4))
    assertTrue(isMountedViewportReady(listOf(500.0, 400.0, 500.0), 450.0, 150.0, 0.4))
  }
  @Test fun sortsAndMergesActualCellsButPreservesAnUnmountedGap() {
    assertEquals(listOf(500.0, 0.0, 100.0, 200.0, 400.0), mergeMountedCellCoverage(
      500.0, listOf(300.0 to 400.0, 200.0 to 310.0, 0.0 to 100.0), 0.4,
    ))
  }

  @Test fun onlyOnePhysicalPixelOfRoundingIsAbsorbed() {
    assertEquals(listOf(500.0, 0.0, 200.0, 200.8, 300.0), mergeMountedCellCoverage(
      500.0, listOf(0.0 to 100.0, 100.3 to 200.0, 200.8 to 300.0), 1.0 / 2.625,
    ))
  }

  @Test fun actualLongThreadCoordinatesDoNotBlockAnAlreadyMountedViewport() {
    val pixel = 1.0 / 2.75
    // 1pxの境界がdpへの換算でわずかに広がるケースと、Floatの配置で1.125pxになるケース。
    for ((end, start) in listOf(
      85504.72727272726 to 85505.09090909091,
      562913.7727272727 to 562914.1818181818,
    )) {
      val cells = listOf((end - 300) to end, start to (start + 400))
      val ready = mergeMountedCellCoverage(1200000.0, cells, pixel)
      assertTrue(isMountedViewportReady(ready, end - 200, 576.0, pixel))
      val missing = mergeMountedCellCoverage(1200000.0, listOf(cells.first(), (start + pixel) to (start + 400)), pixel)
      assertFalse(isMountedViewportReady(missing, end - 200, 576.0, pixel))
    }
  }

  @Test fun bothViewportEdgesUseTheSamePixelGridAndStrictChecksRemainStrict() {
    val pixel = 1.0 / 2.75
    val start = 562914.1818181818
    val end = 562913.7727272727
    val cells = listOf(1200000.0, start, end + 576 - pixel)
    assertTrue(isMountedViewportReady(cells, end, 576.0, pixel))
    assertFalse(isMountedViewportReady(cells, end, 576.0, 0.0))
    assertFalse(isMountedViewportReady(cells, end - pixel, 576.0, pixel))
    assertFalse(isMountedViewportReady(cells, end, 576.0 + pixel, pixel))
  }

  @Test fun noMountedCellsNeverClaimsTheViewportIsReady() {
    assertEquals(listOf(500.0), mergeMountedCellCoverage(500.0, emptyList(), 0.4))
    assertEquals(listOf(500.0), mergeMountedCellCoverage(500.0, listOf(Double.NaN to 200.0, 10.0 to 10.0), 0.4))
  }

  @Test fun clipsCellsToTheCurrentContentWithoutConnectingSeparateRanges() {
    assertEquals(listOf(500.0, 0.0, 100.0, 400.0, 500.0), mergeMountedCellCoverage(
      500.0, listOf(-50.0 to 100.0, 400.0 to 600.0, 700.0 to 800.0), 0.4,
    ))
  }
}
