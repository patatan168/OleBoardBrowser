package expo.modules.androidscrollplaceholder

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Canvas版でも実レスへの重なり・本文終端・スクロール位相を崩さない。 */
class PlaceholderGeometryTest {
  private data class Geometry(val gaps: List<Pair<Double, Double>>, val lines: List<Pair<Double, Int>>)

  private fun geometry(offset: Double, height: Double, coverage: List<Double>): Geometry {
    val gaps = mutableListOf<Pair<Double, Double>>()
    val lines = mutableListOf<Pair<Double, Int>>()
    visitPlaceholderGeometry(offset, height, coverage, { top, bottom -> gaps.add(top to bottom) }, { top, pattern -> lines.add(top to pattern) })
    return Geometry(gaps, lines)
  }

  @Test fun emptyPlaceholderIsReusableOnlyInsideOneCoveredRange() {
    val coverage = listOf(500.0, 0.0, 200.0, 201.0, 500.0)
    assertTrue(canReuseEmptyPlaceholder(true, false, coverage, 250, 250, 2.5f))
    assertFalse(canReuseEmptyPlaceholder(true, false, coverage, 251, 250, 2.5f))
    assertFalse(canReuseEmptyPlaceholder(true, false, coverage, 300, 250, 2.5f))
    assertFalse(canReuseEmptyPlaceholder(true, true, coverage, 250, 250, 2.5f))
    // 隙間から配置済みの範囲へ移った最初のフレームは前の仮表示を消す。
    assertFalse(canReuseEmptyPlaceholder(false, false, coverage, 600, 250, 2.5f))
    assertTrue(canReuseEmptyPlaceholder(true, false, coverage, 600, 250, 2.5f))
  }

  @Test fun fullyCoveredViewportDoesNotDraw() {
    assertEquals(Geometry(emptyList(), emptyList()), geometry(50.0, 100.0, listOf(1000.0, 0.0, 1000.0)))
  }

  @Test fun onlyCompleteLinesInTheGapAreDrawn() {
    val result = geometry(120.0, 100.0, listOf(1000.0, 0.0, 130.0, 190.0, 1000.0))
    assertEquals(listOf(10.0 to 70.0), result.gaps)
    assertEquals(listOf(40.0 to 2), result.lines)
  }

  @Test fun scrollingPreservesTheThreeLinePattern() {
    val result = geometry(120.0, 100.0, listOf(1000.0, 0.0, 128.0, 192.0, 1000.0))
    assertEquals(listOf(8.0 to 72.0), result.gaps)
    assertEquals(listOf(8.0 to 1, 40.0 to 2), result.lines)
    assertEquals(listOf(10.0 to 2), geometry(150.0, 100.0, listOf(1000.0, 0.0, 128.0, 192.0, 1000.0)).lines)
  }

  @Test fun overscrollAndContentEndAreClipped() {
    val beforeStart = geometry(-20.0, 100.0, listOf(64.0))
    assertEquals(listOf(20.0 to 84.0), beforeStart.gaps)
    assertEquals(listOf(20.0 to 0, 52.0 to 1), beforeStart.lines)
    val afterEnd = geometry(40.0, 100.0, listOf(65.0))
    assertEquals(listOf(0.0 to 25.0), afterEnd.gaps)
    assertTrue(afterEnd.lines.isEmpty())
  }

  @Test fun largeOffsetsKeepLocalCoordinatesAndBoundedWork() {
    for (step in 0..200) {
      val offset = 800000.0 + step * 0.125
      val result = geometry(offset, 700.0, listOf(2000000.0))
      assertEquals(listOf(0.0 to 700.0), result.gaps)
      assertTrue(result.lines.size <= 25)
      assertTrue(result.lines.all { (top, pattern) -> top > -7 && top < 700 && pattern in 0..2 })
      assertTrue(result.lines.zipWithNext().all { (a, b) -> b.first - a.first == 32.0 && b.second == (a.second + 1) % 3 })
    }
  }

  @Test fun invalidOrEmptyGeometryDoesNotDraw() {
    for (input in listOf(emptyList(), listOf(0.0), listOf(Double.NaN)))
      assertEquals(Geometry(emptyList(), emptyList()), geometry(0.0, 100.0, input))
    assertTrue(geometry(Double.NaN, 100.0, listOf(1000.0)).gaps.isEmpty())
    assertTrue(geometry(0.0, 0.0, listOf(1000.0)).gaps.isEmpty())
  }
}
