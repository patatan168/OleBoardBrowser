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
