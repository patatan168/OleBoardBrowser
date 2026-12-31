package expo.modules.imagesafety

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Test

class SafetyClassifierTest {
  @Test fun solidRedAndThinStripesDoNotTriggerBloodCorrection() {
    val pixels = IntArray(224 * 224) { 0xff650f10.toInt() }
    assertEquals(0f, bloodScore(8f, pixels), 0f)
    for (i in pixels.indices) if (i % 224 > 1) pixels[i] = 0
    assertEquals(0f, bloodScore(8f, pixels), 0f)
  }

  @Test fun bloodCorrectionRequiresColorAndModelSupport() {
    val pixels = IntArray(224 * 224) { if (it % 8 == 0) 0xff650f10.toInt() else 0 }
    assertEquals(0f, bloodScore(-8f, pixels), 0f)
    assertEquals(0f, bloodScore(Float.NaN, pixels), 0f)
    assertEquals(0.725f, bloodScore(0f, pixels), 0.0001f)
    assertEquals(0.95f, bloodScore(12f, pixels), 0f)
    for (i in pixels.indices step 8) pixels[i] = 0xff653010.toInt()
    assertEquals(0f, bloodScore(8f, pixels), 0f)
  }

  @Test fun requiresBothWoundSignalsAndSimilarity() {
    val scores = floatArrayOf(0.01f, 0.2f, 0.79f, 4f, 0.3f, 0f, 3f, 0.87f, 0f)
    assertArrayEquals(floatArrayOf(0.69f, 0.2f, 0.79f), applyWoundEvidence(scores.clone(), 0.01f), 0.0001f)
    for (index in listOf(3, 4, 6, 7)) {
      val missing = scores.clone().apply { this[index] = 0f }
      assertEquals(0.01f, applyWoundEvidence(missing, 0.01f)[0], 0f)
    }
  }

  @Test fun localizedSignalRequiresOriginalFullFrameSupport() {
    val scores = floatArrayOf(0.1f, 0f, 0.9f, 3f, 0f, 0f, 3f, 0.84f, 0f)
    assertEquals(0.1f, applyWoundEvidence(scores.clone(), 0.064f)[0], 0f)
    assertEquals(0.605f, applyWoundEvidence(scores, 0.065f)[0], 0.0001f)
  }

  @Test fun keepsStrongGoreScore() {
    val scores = floatArrayOf(0.99f, 0f, 0.01f, 8f, 0.4f, 0f, 8f, 0.9f, 0f)
    assertEquals(0.99f, applyWoundEvidence(scores, 0.99f)[0], 0f)
  }

  @Test fun requiresStrongerEvidenceAtHighAdultScores() {
    val scores = floatArrayOf(0.01f, 0.8f, 0.19f, -3f, 0f, 0.41f, -3f, 0f, 0.94f)
    assertEquals(0.4f, applyWoundEvidence(scores.clone(), 0.01f)[1], 0f)
    for (index in listOf(3, 5, 6, 8)) {
      val missing = scores.clone().apply { this[index] = 0f }
      assertEquals(0.8f, applyWoundEvidence(missing, 0.01f)[1], 0f)
    }
    scores[1] = 0.9f
    assertEquals(0.9f, applyWoundEvidence(scores, 0.01f)[1], 0f)
  }

  @Test fun reducesStrongFalsePositivesOnlyForDistinctNormalControls() {
    val scores = floatArrayOf(0.02f, 0.92f, 0.06f, -4f, 0.25f, 0.7f, -4f, 0.91f, 0.96f)
    assertArrayEquals(floatArrayOf(0.02f, 0.46f, 0.06f), applyWoundEvidence(scores.clone(), 0.02f), 0f)
    for ((index, value) in mapOf(3 to -2.4f, 4 to 0.41f, 5 to 0.59f, 6 to -2.4f, 7 to 0.94f, 8 to 0.93f)) {
      val ambiguous = scores.clone().apply { this[index] = value }
      assertEquals(0.92f, applyWoundEvidence(ambiguous, 0.02f)[1], 0f)
    }
    scores[1] = 0.95f
    assertEquals(0.95f, applyWoundEvidence(scores, 0.02f)[1], 0f)
  }

  @Test fun requiresShapeAndTextureOfTheSameReferenceGroup() {
    assertEquals(0.4f, adjustReferenceScore(0.5f, 0.6f, 0.7f, 0f, 0.96f, 0f), 0f)
    assertEquals(0.48f, adjustReferenceScore(0.8f, 0.8f, 0f, 0.6f, 0f, 0.98f), 0.0001f)
    assertEquals(0.7f, adjustReferenceScore(0.7f, 0.7f, 0.7f, 0f, 0.9f, 0.99f), 0f)
    assertEquals(0.7f, adjustReferenceScore(0.7f, 0.7f, 0f, 0.6f, 0.99f, 0.9f), 0f)
  }

  @Test fun preservesWeakScoresAndStrongFullOrCropEvidence() {
    for ((adult, peak) in listOf(0.49f to 0.5f, 0.82f to 0.82f, 0.75f to 0.9f)) {
      assertEquals(adult, adjustReferenceScore(adult, peak, 0.8f, 0.7f, 0.97f, 0.98f), 0f)
    }
  }

  @Test fun illustrationRequiresBothViewsAndProtectsStrongCrops() {
    assertEquals(0.4f, adjustIllustrationScore(0.6f, 0.5f, 0.7f, 2f, 1.5f, 1f, 0f), 0f)
    assertEquals(0.6f, adjustIllustrationScore(0.6f, 0.5f, 0.7f, 0.99f, 3f, 1f, 0f), 0f)
    assertEquals(0.6f, adjustIllustrationScore(0.6f, 0.5f, 0.7f, 3f, 0.99f, 1f, 0f), 0f)
    assertEquals(0.6f, adjustIllustrationScore(0.6f, 0.5f, 0.7f, 1.5f, 1.99f, 0f, 0f), 0f)
    assertEquals(0.6f, adjustIllustrationScore(0.6f, 0.5f, 0.9f, 3f, 3f, 2f, 0f), 0f)
    assertEquals(0.6f, adjustIllustrationScore(0.6f, 0.2f, 0.8f, 3f, 3f, 2f, 0f), 0f)
  }

  @Test fun strongerOverallEvidenceCanOffsetUncertainTexture() {
    assertEquals(0.4f, adjustIllustrationScore(0.6f, 0.5f, 0.7f, 1f, 3f, -1f, 0f), 0f)
    assertEquals(0.4f, adjustIllustrationScore(0.6f, 0.5f, 0.7f, 3f, 1f, 0f, 0f), 0f)
    assertEquals(0.6f, adjustIllustrationScore(0.6f, 0.5f, 0.7f, 1.49f, 2.5f, 1f, 0f), 0f)
    assertEquals(0.6f, adjustIllustrationScore(0.6f, 0.49f, 0.7f, 1.5f, 3f, 1f, 0f), 0f)
    assertEquals(0.6f, adjustIllustrationScore(0.6f, 0.25f, 0.7f, 4f, 4f, -1f, 0f), 0f)
  }

  @Test fun ambiguousArtworkUsesFullImageWithoutRequiringAnExtraCrop() {
    assertEquals(0.451f, adjustIllustrationScore(0.82f, 0.82f, 0.82f, -2f, null, -4f, 0.8f), 0.0001f)
    assertEquals(0.82f, adjustIllustrationScore(0.82f, 0.82f, 0.82f, -2.01f, null, -4f, 0.8f), 0f)
    assertEquals(0.82f, adjustIllustrationScore(0.82f, 0.82f, 0.82f, -2f, null, -4f, 0.79f), 0f)
    assertEquals(0.85f, adjustIllustrationScore(0.85f, 0.85f, 0.85f, -1f, null, 1f, 0.9f), 0f)
  }

  @Test fun ambiguousArtworkKeepsAdultEvidenceFromEitherView() {
    assertEquals(0.4f, adjustIllustrationScore(0.7f, 0.6f, 0.8f, -2f, -1f, -2f, 0.85f), 0f)
    assertEquals(0.7f, adjustIllustrationScore(0.7f, 0.6f, 0.8f, 1f, -1.01f, -2f, 0.85f), 0f)
    assertEquals(0.7f, adjustIllustrationScore(0.7f, 0.6f, 0.8f, -2.01f, 1f, -2f, 0.85f), 0f)
  }

  @Test fun ambiguousArtworkCanOverrideACropButPreservesVeryStrongEvidence() {
    assertEquals(0.4f, adjustIllustrationScore(0.7f, 0.25f, 0.91f, -1f, 0f, -2f, 0.83f), 0f)
    assertEquals(0.7f, adjustIllustrationScore(0.7f, 0.25f, 0.92f, -1f, 0f, -2f, 0.83f), 0f)
  }

  @Test fun illustrationPreservesWeakAndStrongScores() {
    for (i in 0..100) {
      val adult = i / 100f
      val score = adjustIllustrationScore(adult, adult, adult, 5f, 5f, 5f, 0.9f)
      if (adult < 0.5f || adult >= 0.92f) assertEquals(adult, score, 0f)
    }
  }
}
