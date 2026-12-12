package expo.modules.androidscrollplaceholder

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** 実機の195pxの分離更新を再現し、描画される各フレームで相対座標を維持する。 */
class ScrollCorrectionTest {
  @Test fun momentumStopUsesItsOwnGenerationAndDoesNotCancelLayoutCorrection() {
    val correction = ScrollCorrection()
    assertFalse(correction.claimMomentumStop(0))
    assertTrue(correction.claimMomentumStop(1))
    assertFalse(correction.claimMomentumStop(1))
    assertFalse(correction.claimMomentumStop(0))
    assertEquals(26, correction.apply(1, true, 2.625, 10.0, true))
    assertTrue(correction.claimMomentumStop(2))
  }

  @Test fun pendingDeltasCoalesceAndAnAbsoluteJumpReplacesThem() {
    val first = listOf(1.0, 2.0, 30.0)
    val next = combineScrollCorrections(first, listOf(2.0, 2.0, -20.0))
    assertEquals(listOf(2.0, 2.0, 10.0), next)
    assertEquals(next, combineScrollCorrections(next, listOf(2.0, 2.0, -20.0)))
    assertEquals(next, combineScrollCorrections(next, first))
    assertEquals(listOf(3.0, 1.0, 5000.0), combineScrollCorrections(next, listOf(3.0, 1.0, 5000.0)))
  }

  @Test fun signedRelativeCorrectionRunsOnceWithoutClampingItsDelta() {
    val correction = ScrollCorrection()
    assertEquals(-52, correction.apply(1, true, 2.625, -20.0, true))
    assertNull(correction.apply(1, true, 2.625, -20.0, true))
    assertEquals(53, correction.apply(2, true, 2.625, 20.0, true))
    assertEquals(0, correction.apply(3, true, 2.625, -20.0))
  }

  @Test fun outOfOrderReplayCannotRebaseAfterANewerPositionHasBeenResolved() {
    val correction = ScrollCorrection()
    assertEquals(300, correction.apply(3, true, 1.0, 300.0))
    assertTrue(correction.hasResolved(1))
    assertNull(correction.apply(1, true, 1.0, 100.0))
    assertNull(correction.apply(3, true, 1.0, 300.0))
    assertEquals(400, correction.apply(4, true, 1.0, 400.0))
  }

  @Test fun capturedStopKeepsTheSameScreenPosition() {
    val correction = ScrollCorrection()
    assertNull(correction.apply(0, false, 3.25, 412016.0))
    val next = correction.apply(1, true, 3.25, 411956.07692307694)
    assertEquals(1338857, next)
    assertEquals(195 - 1339052, -next!!)
  }

  @Test fun rebaseRunsOnceForEitherDebtSign() {
    for (debt in listOf(-60.0, 60.0)) {
      val correction = ScrollCorrection()
      assertNull(correction.apply(0, false, 3.25, 5000.0))
      val after = correction.apply(1, true, 3.25, 5100.0 + debt)
      assertEquals((-debt * 3.25).toInt() - 16575, -after!!)
      assertNull(correction.apply(1, true, 3.25, 5100.0 + debt))
    }
  }

  @Test fun contentShrinkDoesNotApplyTheDebtTwice() {
    val correction = ScrollCorrection()
    correction.apply(0, false, 3.25, 5060.0)
    val after = correction.apply(1, true, 3.25, 5000.0)
    assertEquals(16250, after)
  }

  @Test fun laterExplicitJumpCancelsThePendingRebase() {
    val correction = ScrollCorrection()
    correction.apply(0, false, 3.25, 5000.0)
    assertNull(correction.apply(2, false, 3.25, 9000.0))
    assertNull(correction.apply(2, true, 3.25, 5000.0))
  }
}
