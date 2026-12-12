package expo.modules.androidscrollplaceholder

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ScrollContinuityTest {
  @Test fun remainsActiveUntilThreeStableFrames() {
    val state = ScrollContinuity(3)
    assertTrue(state.observe(120))
    assertTrue(state.active)
    assertTrue(state.advanceFrame(120))
    assertTrue(state.advanceFrame(120))
    assertFalse(state.advanceFrame(120))
    assertFalse(state.active)
  }

  @Test fun movementRestartsTheStableFrameCount() {
    val state = ScrollContinuity(3)
    state.observe(120)
    assertTrue(state.advanceFrame(120))
    assertTrue(state.advanceFrame(180))
    assertTrue(state.advanceFrame(180))
    assertTrue(state.advanceFrame(180))
    assertFalse(state.advanceFrame(180))
  }

  @Test fun resetStopsDetachedViewImmediately() {
    val state = ScrollContinuity()
    state.observe(120)
    state.reset()
    assertFalse(state.active)
    assertFalse(state.advanceFrame(120))
  }
}
