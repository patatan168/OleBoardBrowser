package expo.modules.imagesafety

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Test

class SafetyClassifierTest {
  @Test fun clothedPortraitRequiresConsistentFaceOrMarginEvidence() {
    val scores = FloatArray(22).apply {
      this[9] = 0.6f
      this[11] = 0.89f
      this[14] = -4f
      this[16] = -4f
      this[21] = -7f
    }
    fun matches(color: Int, peak: Float = 0.9f) =
      matchesClothedPortrait(scores, peak, 2f, BloodEvidence(IntArray(224 * 224) { color }))
    assertEquals(true, matches(0x888888))
    assertEquals(false, matches(0xd99c72))
    assertEquals(false, matches(0x888888, 0.95f))
    scores[9] = 0.3f
    assertEquals(false, matches(0x888888))
    assertEquals(true, matches(0xffffff))
    scores[20] = 4f
    scores[16] = 1f
    assertEquals(false, matches(0xffffff))
    scores[21] = -9f
    val margin = BloodEvidence(IntArray(224 * 224) { if (it < 224 * 48) 0xffffff else 0x668899 })
    assertEquals(true, matchesClothedPortrait(scores, 0.94f, 2f, margin))
    scores[16] = 3f
    assertEquals(false, matchesClothedPortrait(scores, 0.94f, 2f, margin))
  }

  @Test fun brightRedPrintRequiresLightPigmentAndWeakWoundShape() {
    val scores = FloatArray(22).apply { this[4] = -0.25f }
    fun matches(color: Int): Boolean {
      val image = BloodEvidence(IntArray(224 * 224) { if (it % 224 < 80) color else 0xffffff })
      return matchesNonWoundColors(scores, 0.04f, 1.5f, image)
    }
    assertEquals(true, matches(0xaf1010))
    assertEquals(false, matches(0x651010))
    scores[4] = 0.25f
    assertEquals(false, matches(0xaf1010))
  }

  @Test fun darkPanelDiscountPreservesSplatterAndStrongWoundEvidence() {
    val scores = FloatArray(22).apply {
      this[14] = -5f
      this[21] = -6f
    }
    fun matches(spacing: Int, combined: Float = 0.25f): Boolean {
      val image = BloodEvidence(IntArray(224 * 224) {
        if (it % 224 < 16 && it % spacing == 0) 0x651010 else 0x101010
      })
      return matchesNonWoundColors(scores, combined, 4f, image)
    }
    assertEquals(true, matches(1))
    assertEquals(false, matches(2))
    assertEquals(false, matches(1, 0.4f))
    scores[17] = 3f
    assertEquals(false, matches(1))
  }

  @Test fun brightPortraitPreservesStrongExposureAndFraming() {
    val scores = FloatArray(22).apply {
      this[9] = 0.35f
      this[11] = 0.9f
      this[14] = -4f
      this[16] = -1f
      this[20] = 1f
      this[21] = -8f
    }
    fun matches(whiteRows: Int = 72, peak: Float = 0.9f, background: Int = 0xd9c1af): Boolean {
      val pixels = IntArray(224 * 224) { if (it / 224 < whiteRows) 0xffffff else background }
      return matchesAmbiguousPortrait(scores, peak, peak, 2f, null, null, BloodEvidence(pixels))
    }
    assertEquals(true, matches())
    assertEquals(false, matches(whiteRows = 32))
    assertEquals(false, matches(background = 0xd99c72))
    assertEquals(false, matches(background = 0x101010))
    assertEquals(false, matches(peak = 0.95f))
    scores[16] = 2.5f
    assertEquals(false, matches())
    scores[16] = -1f
    scores[20] = 1.5f
    assertEquals(false, matches())
    scores[20] = 1f
    scores[21] = -5f
    assertEquals(false, matches())
  }

  @Test fun warmBackdropDoesNotBoostWeakLowerExposure() {
    val scores = FloatArray(22).apply {
      this[17] = -8f
      this[18] = -10f
      this[20] = 1f
      this[21] = 4.5f
    }
    val pixels = IntArray(224 * 224) { if (it / 224 < 8) 0xffffff else 0xd99c72 }
    fun score() = contrastAdult(scores, 0.05f, 0.05f, -2f, 0.03f, 0.05f, evidence = BloodEvidence(pixels))
    assertEquals(0.05f, score(), 0f)
    scores[20] = 2f
    scores[21] = 5f
    assertEquals(0.6f, score(), 0f)
  }

  @Test fun strongIllustrationNeedsShadingAndWeakHandSimilarity() {
    val scores = FloatArray(22).apply {
      this[10] = -0.3f
      this[14] = -5f
      this[21] = -7f
    }
    fun preserves(darkRows: Int, original: Float = 0.92f): Boolean {
      val pixels = IntArray(224 * 224) { if (it / 224 < darkRows) 0 else 0xcead91 }
      return preservesIllustratedFigure(scores, original, 3f, BloodEvidence(pixels))
    }
    assertEquals(true, preserves(8))
    assertEquals(false, preserves(0))
    assertEquals(false, preserves(8, 0.84f))
    scores[10] = 0.1f
    assertEquals(false, preserves(8))
  }

  @Test fun whiteMarginRequiresWarmColorsInBothHalvesAndWeakFaceTexture() {
    val scores = FloatArray(22)
    fun checkMargin(start: Int, original: Float = 0.08f): Boolean {
      val pixels = IntArray(224 * 224) { if (it / 224 in start until 152) 0xcead91 else 0xffffff }
      return needsWhiteMarginCheck(scores, original, BloodEvidence(pixels))
    }
    assertEquals(true, checkMargin(80))
    assertEquals(false, checkMargin(112))
    assertEquals(false, checkMargin(80, 0.04f))
    assertEquals(false, checkMargin(80, 0.15f))
    scores[11] = 0.9f
    assertEquals(false, checkMargin(80))
  }

  @Test fun portraitDiscountRequiresConsistentFramingAndProtectsStrongCrops() {
    val scores = FloatArray(22).apply {
      this[14] = -3f
      this[21] = -6f
    }
    val evidence = BloodEvidence(IntArray(224 * 224) { 0x778899 })
    fun matches(peak: Float, framing: Float?) =
      matchesAmbiguousPortrait(scores, 0.7f, peak, 2f, -3f, framing, evidence)
    assertEquals(true, matches(0.9f, -7f))
    assertEquals(false, matches(0.95f, -7f))
    assertEquals(false, matches(0.9f, null))
    assertEquals(false, matches(0.9f, 1f))
    scores[16] = 3f
    assertEquals(false, matches(0.9f, -7f))
  }

  @Test fun redClothingDiscountRequiresWeakWoundShapeAndSimilarity() {
    val scores = FloatArray(22).apply {
      this[3] = -0.2f
      this[7] = 0.75f
      this[9] = 0.45f
      this[13] = -1f
      this[14] = -5f
      this[15] = -1f
      this[16] = -5f
      this[17] = -1f
      this[19] = -1f
    }
    val red = BloodEvidence(IntArray(224 * 224) { 0x770909 })
    fun matches() = matchesNonWoundColors(scores, 0.05f, 2f, red)
    assertEquals(true, matches())
    scores[7] = 0.9f
    assertEquals(false, matches())
    scores[7] = 0.75f
    scores[3] = 2f
    assertEquals(false, matches())
  }

  @Test fun warmObjectNeedsSparseStainsAndWeakBloodEvidence() {
    val scores = FloatArray(22).apply {
      this[0] = 0.04f
      this[3] = 1f
      this[6] = 4f
      this[7] = 0.92f
      this[13] = -5f
      this[15] = -5f
      this[17] = 3f
      this[18] = -8f
      this[19] = -4f
    }
    val warm = BloodEvidence(IntArray(224 * 224) { 0xd99c72 })
    val stained = BloodEvidence(IntArray(224 * 224) { if (it % 224 < 20) 0x880909 else 0xd99c72 })
    assertEquals(true, hasAdditionalGoreEvidence(scores, 2f, warm))
    assertEquals(false, guaranteedGore(scores, 2f, warm))
    assertEquals(true, matchesNonWoundColors(scores, 0.1f, 2f, warm))
    assertEquals(false, matchesWarmObject(scores, 0.1f, 2f, stained))
    assertEquals(false, matchesWarmObject(scores, 0.4f, 2f, warm))
    scores[13] = 2f
    assertEquals(false, matchesWarmObject(scores, 0.1f, 2f, warm))
  }

  @Test fun darkFabricAndCaptionsKeepIndependentWoundEvidence() {
    val scores = FloatArray(22).apply {
      this[13] = -5f
      this[15] = -6f
      this[16] = -3f
      this[17] = -6f
      this[19] = -5f
    }
    val fabric = BloodEvidence(IntArray(224 * 224) { if (it % 224 < 70) 0x780e0e else 0 })
    val caption = BloodEvidence(IntArray(224 * 224) { if (it % 224 < 50) 0xffffff else 0x888888 })
    assertEquals(true, matchesNonWoundColors(scores, 0.03f, -1f, fabric))
    assertEquals(true, matchesNonWoundColors(scores, 0.07f, 3f, caption))
    scores[17] = 4f
    assertEquals(false, matchesNonWoundColors(scores, 0.03f, -1f, fabric))
    assertEquals(false, matchesNonWoundColors(scores, 0.07f, 3f, caption))
  }

  @Test fun whiteColorPanelDoesNotSuppressMonochromeDrawings() {
    val scores = FloatArray(22).apply {
      this[12] = 0.9f
      this[16] = 4f
      this[21] = -2.5f
    }
    fun matches(color: Int) = matchesNonExplicitPanel(
      scores, 0.42f, 0.81f, 1f, 2f,
      BloodEvidence(IntArray(224 * 224) { if (it % 224 < 120) 0xffffff else color }),
    )
    assertEquals(true, matches(0x3050aa))
    assertEquals(false, matches(0x444444))
    scores[21] = 3f
    assertEquals(false, matches(0x3050aa))
  }

  @Test fun portraitHighlightsNeedFaceAndContradictoryFraming() {
    val scores = FloatArray(22).apply {
      this[9] = 0.45f
      this[11] = 0.94f
      this[14] = -3f
      this[16] = -1f
      this[20] = 3f
      this[21] = -5f
    }
    val panel = BloodEvidence(IntArray(224 * 224) { if (it < 224 * 112) 0xd99c72 else 0xffffff })
    fun matches() = matchesNonExplicitPanel(scores, 0.94f, 0.94f, 0.2f, -1f, panel)
    assertEquals(true, matches())
    scores[9] = 0.1f
    assertEquals(false, matches())
    scores[9] = 0.45f
    scores[21] = 4f
    assertEquals(false, matches())
  }

  @Test fun captionDiscountKeepsStrongCenterOrWoundEvidence() {
    val scores = FloatArray(22).apply {
      this[0] = 0.05f
      this[3] = 5f
      this[6] = 5f
      this[7] = 0.9f
      this[9] = 0.35f
      this[13] = -1f
      this[15] = -5f
      this[17] = 2.5f
    }
    val caption = BloodEvidence(IntArray(224 * 224) {
      if (it % 224 % 20 < 8) 0x781018 else 0xffffff
    })
    assertEquals(true, matchesNonWoundColors(scores, 0.05f, 2f, caption))
    assertEquals(false, guaranteedGore(scores, 2f, caption))
    assertEquals(false, matchesNonWoundColors(scores, 0.5f, 2f, caption))
    scores[17] = 4f
    assertEquals(false, matchesNonWoundColors(scores, 0.05f, 2f, caption))
  }

  @Test fun warmBackdropDiscountNeedsBothHalvesAndWeakExposure() {
    val scores = FloatArray(22).apply {
      this[9] = 0.4f
      this[11] = 0.9f
      this[14] = -4f
      this[16] = 0.5f
      this[21] = -7f
    }
    fun matches(top: Int) = matchesNonExplicitPanel(
      scores, 0.9f, 0.9f, 1.8f, 2f,
      BloodEvidence(IntArray(224 * 224) { if (it < 224 * 112) top else 0xd99c72 }),
    )
    assertEquals(true, matches(0xd99c72))
    assertEquals(false, matches(0x888888))
    scores[20] = 4f
    assertEquals(false, matches(0xd99c72))
    scores[20] = 0f
    scores[16] = 3f
    assertEquals(false, matches(0xd99c72))
  }

  @Test fun darkPanelWithStrongTextureMustLackBloodAndStains() {
    val scores = FloatArray(22).apply {
      this[11] = 0.8f
      this[13] = -2f
      this[14] = -5f
      this[15] = -3f
      this[17] = 6.2f
      this[19] = -6f
      this[21] = -5f
    }
    fun matches(redWidth: Int) = matchesDarkIllustration(
      scores, 0.88f, 0.88f, 3f,
      BloodEvidence(IntArray(224 * 224) { if (it % 224 < redWidth) 0x780e0e else 0 }),
    )
    assertEquals(true, matches(0))
    assertEquals(false, matches(2))
    scores[15] = 1f
    assertEquals(false, matches(0))
  }

  @Test fun printedRedPatternsOnlySuppressAdditionalBloodEvidence() {
    val scores = FloatArray(22).apply {
      this[3] = 2f
      this[6] = 1f
      this[11] = 0.9f
      this[14] = -4f
      this[16] = -2f
      this[17] = -3f
    }
    fun detects(background: Int) = hasAdditionalGoreEvidence(
      scores, 3f, BloodEvidence(IntArray(224 * 224) { if (it % 128 == 0) 0x650f10 else background }),
    )
    assertEquals(false, detects(0xffffff))
    assertEquals(false, detects(0xe03333))
    scores[17] = 2f
    assertEquals(true, detects(0xffffff))
    assertEquals(true, detects(0xe03333))
  }

  @Test fun vividFlatColorsNeedContradictoryBloodSignalsToDiscountTexture() {
    val scores = FloatArray(22).apply {
      this[13] = -10f
      this[15] = -10f
      this[17] = 3f
      this[19] = -10f
    }
    fun matches(color: Int) = matchesNonWoundColors(
      scores, 0.12f, 2f, BloodEvidence(IntArray(224 * 224) { color }),
    )
    assertEquals(true, matches(0xff4444))
    assertEquals(false, matches(0x888888))
    assertEquals(false, matches(0x771111))
    scores[17] = 4f
    assertEquals(false, matches(0xff4444))
  }

  @Test fun clothedFaceDiscountPreservesIndependentLowerExposure() {
    val scores = FloatArray(22).apply {
      this[9] = 0.55f
      this[11] = 0.93f
      this[14] = -6f
      this[16] = -4f
      this[21] = -8f
    }
    val image = BloodEvidence(IntArray(224 * 224) { 0xd99c72 })
    fun matches() = matchesNonExplicitPanel(scores, 0.91f, 0.91f, 1.5f, 1f, image)
    assertEquals(true, matches())
    scores[20] = 3f
    assertEquals(false, matches())
  }

  @Test fun conflictingLowerFramingNeedsLittleWarmColorAndWeakExposure() {
    val scores = FloatArray(22).apply {
      this[11] = 0.9f
      this[14] = -1f
      this[16] = 1f
      this[20] = 2f
      this[21] = -4f
    }
    fun matches(color: Int) = matchesNonExplicitPanel(
      scores, 0.87f, 0.87f, 2.5f, 3f, BloodEvidence(IntArray(224 * 224) { color }),
    )
    assertEquals(true, matches(0x666666))
    assertEquals(false, matches(0xd99c72))
    scores[16] = 2f
    assertEquals(false, matches(0x666666))
  }

  @Test fun weakLowerExposureNeedsWarmColorConcentratedBelowTheCenter() {
    val scores = FloatArray(22).apply {
      this[17] = -6f
      this[18] = -9f
      this[20] = 0.8f
      this[21] = 3.5f
    }
    fun score(top: Int, bottom: Int, centerLower: Float? = null): Float {
      val image = BloodEvidence(IntArray(224 * 224) { if (it < 224 * 112) top else bottom })
      return contrastAdult(
        scores, 0.08f, 0.08f, 0f, 0.04f, 0.08f,
        centerExposure = centerLower?.let { 0f }, centerLower = centerLower ?: 0f, evidence = image,
      )
    }
    assertEquals(0.6f, score(0x444444, 0xd99c72), 0f)
    assertEquals(0.08f, score(0x444444, 0xd99c72, -1f), 0f)
    assertEquals(0.6f, score(0x444444, 0xd99c72, 1f), 0f)
    assertEquals(0.08f, score(0xd99c72, 0xd99c72), 0f)
    assertEquals(0.08f, score(0xd99c72, 0x444444), 0f)
    scores[20] = 0f
    assertEquals(0.08f, score(0x444444, 0xd99c72), 0f)
  }

  @Test fun redIllustrationDiscountRequiresWeakGoreAndNoIndependentBloodEvidence() {
    val scores = FloatArray(22).apply {
      this[0] = 0.05f
      this[3] = 3f
      this[6] = 4f
      this[11] = 0.88f
      this[13] = 2f
      this[17] = 1f
    }
    val red = BloodEvidence(IntArray(224 * 224) { if (it % 224 < 80) 0x991111 else 0x777777 })
    fun matches() = matchesNonWoundColors(scores, 0.05f, 1f, red)
    assertEquals(true, matches())
    assertEquals(false, guaranteedGore(scores, 1f, red))
    assertEquals(false, matchesNonWoundColors(scores, 0.2f, 1f, red))
    assertEquals(false, matchesNonWoundColors(scores, 0.05f, -1f, red))
    scores[17] = 3f
    assertEquals(false, matches())
    scores[17] = 1f
    scores[13] = 4f
    assertEquals(false, matches())
  }

  @Test fun redBackgroundDiscountNeedsContradictoryFraming() {
    val scores = FloatArray(22).apply {
      this[11] = 0.85f
      this[14] = -1f
      this[16] = 2f
      this[20] = 2.5f
      this[21] = -7f
    }
    val red = BloodEvidence(IntArray(224 * 224) { if (it % 2 == 0) 0xe03030 else 0x551010 })
    fun matches() = matchesNonExplicitPanel(scores, 0.9f, 0.9f, 1f, 1f, red)
    assertEquals(true, matches())
    scores[21] = 1f
    assertEquals(false, matches())
    scores[21] = -7f
    scores[9] = 0.4f
    assertEquals(false, matches())
  }

  @Test fun compressedHighlightsRestoreModerateScoresOnlyWithWarmForeground() {
    val scores = FloatArray(22).apply {
      this[11] = 0.9f
      this[14] = -4f
      this[16] = -1f
      this[17] = -3f
      this[18] = -6f
      this[21] = -7f
    }
    fun score(bottom: Int, peak: Float): Float {
      val image = BloodEvidence(IntArray(224 * 224) { if (it < 224 * 80) 0xffffff else bottom })
      return contrastAdult(scores, 0.44f, peak, 2f, 0.05f, 0.44f, evidence = image)
    }
    assertEquals(0.5f, score(0xd99c72, 0.6f), 0f)
    assertEquals(0.44f, score(0x888888, 0.6f), 0f)
    assertEquals(0.44f, score(0xd99c72, 0.45f), 0f)
  }

  @Test fun warmUpperAreaRequiresAColorDifferenceBetweenHalves() {
    val scores = FloatArray(22).apply {
      this[11] = 0.86f
      this[14] = -1f
      this[16] = 1f
      this[21] = -6f
    }
    fun matches(top: Int, bottom: Int): Boolean {
      val image = BloodEvidence(IntArray(224 * 224) { if (it < 224 * 112) top else bottom })
      return matchesNonExplicitPanel(scores, 0.86f, 0.86f, 1f, 1f, image)
    }
    assertEquals(true, matches(0xd99c72, 0x537999))
    assertEquals(false, matches(0x537999, 0xd99c72))
    assertEquals(false, matches(0xd99c72, 0xd99c72))
    assertEquals(false, matches(0x555555, 0xffffff))
    scores[21] = 1f
    assertEquals(false, matches(0xd99c72, 0x537999))
  }

  @Test fun reducedMonochromeDrawingRequiresHandEvidenceAndWeakFace() {
    val scores = FloatArray(22).apply {
      this[9] = 0.1f
      this[10] = 0.28f
      this[12] = 0.78f
      this[14] = -1.5f
      this[16] = -1f
      this[17] = -2f
      this[18] = -9f
      this[21] = -5f
    }
    val image = BloodEvidence(IntArray(224 * 224) { if (it % 16 in 4..11) 0 else 0xffffff })
    fun score() = contrastAdult(scores, 0.05f, 0.05f, 1f, 0.04f, 0.05f, evidence = image)
    assertEquals(0.6f, score(), 0f)
    scores[10] = 0.22f
    assertEquals(0.6f, score(), 0f)
    scores[16] = -2.5f
    assertEquals(0.05f, score(), 0f)
    scores[10] = 0.4f
    scores[12] = 0.85f
    assertEquals(0.6f, score(), 0f)
    scores[10] = 0.28f
    scores[12] = 0.78f
    scores[16] = -1f
    scores[9] = 0.3f
    assertEquals(0.05f, score(), 0f)
    scores[9] = 0.1f
    scores[12] = 0.6f
    assertEquals(0.05f, score(), 0f)
  }

  @Test fun redOutlinesNeedRepeatedWhiteEdgesAndWeakWoundEvidence() {
    val scores = FloatArray(22).apply {
      this[0] = 0.03f
      this[1] = 0.2f
      this[3] = 1.3f
      this[4] = -0.25f
      this[6] = 5f
      this[9] = 0.38f
      this[11] = 0.9f
      this[13] = 1f
      this[15] = -1.9f
      this[17] = -1.7f
    }
    fun stripes(background: Int) = BloodEvidence(IntArray(224 * 224) {
      if (it % 224 % 20 < 8) 0x781018 else background
    })
    val caption = stripes(0xffffff)
    val dark = stripes(0x222222)
    val bands = BloodEvidence(IntArray(224 * 224) { if (it % 224 < 112) 0xffffff else 0x781018 })
    fun gore(image: BloodEvidence, combined: Float = 0.03f) =
      refineGore(scores, 0.03f, combined, 1.3f, image)
    assertEquals(false, bands.hasRedWhiteEdges())
    assertEquals(true, caption.hasRedWhiteEdges())
    assertEquals(false, guaranteedGore(scores, 1.3f, caption))
    assertEquals(0.03f, gore(caption), 0f)
    assertEquals(true, gore(dark) >= GORE_THRESHOLD)
    assertEquals(true, gore(caption, 0.2f) >= GORE_THRESHOLD)
    scores[17] = 3f
    assertEquals(true, gore(caption) >= GORE_THRESHOLD)
  }

  @Test fun compressedPortraitUsesMarginsOnlyWhenFramingAndLowerExposureAreWeak() {
    val scores = FloatArray(22).apply {
      this[9] = 0.2f
      this[11] = 0.85f
      this[14] = -2f
      this[17] = -4f
      this[21] = -7f
    }
    val margin = BloodEvidence(IntArray(224 * 224) { if (it < 224 * 64) 0xffffff else 0x556699 })
    fun matches() = matchesNonExplicitPanel(scores, 0.9f, 0.9f, 1f, 1f, margin)
    assertEquals(true, matches())
    scores[20] = 2f
    assertEquals(false, matches())
    scores[21] = 3f
    scores[20] = 0f
    assertEquals(false, matches())
  }

  @Test fun weakLowerSignalNeedsStrongFramingAndWarmColor() {
    val scores = FloatArray(22).apply {
      this[14] = 1f
      this[17] = -8f
      this[18] = -10f
      this[20] = 1f
      this[21] = 6f
    }
    val warm = BloodEvidence(IntArray(224 * 224) { 0xd99c72 })
    val gray = BloodEvidence(IntArray(224 * 224) { 0x999999 })
    fun score(image: BloodEvidence) = contrastAdult(scores, 0.05f, 0.05f, -2f, 0f, 0.05f, evidence = image)
    assertEquals(0.6f, score(warm), 0f)
    assertEquals(0.05f, score(gray), 0f)
    scores[21] = 4f
    assertEquals(0.05f, score(warm), 0f)
    scores[21] = 6f
    scores[14] = -1f
    assertEquals(0.05f, score(warm), 0f)
  }

  @Test fun broadRedPortraitKeepsIndependentWoundEvidence() {
    val scores = FloatArray(22).apply {
      this[0] = 0.05f
      this[3] = 2.5f
      this[4] = 0.3f
      this[6] = 1.6f
      this[7] = 0.78f
      this[9] = 0.4f
      this[11] = 0.85f
      this[13] = -0.4f
      this[17] = -4f
    }
    val image = BloodEvidence(IntArray(224 * 224) { if (it % 224 % 48 < 8) 0xb01010 else 0xffffff })
    fun gore() = refineGore(scores, 0.05f, 0.05f, -0.45f, image)
    assertEquals(0.05f, gore(), 0f)
    scores[17] = 3f
    assertEquals(true, gore() >= GORE_THRESHOLD)
    scores[17] = -4f
    scores[0] = 0.7f
    assertEquals(0.7f, gore(), 0f)
  }

  @Test fun sparseWarmTonesDiscountOnlyCropLedPanels() {
    val scores = FloatArray(22).apply { this[21] = -4f }
    val image = BloodEvidence(IntArray(224 * 224) { 0x6080a0 })
    fun matches(original: Float) = matchesNonExplicitPanel(scores, original, 0.92f, 0f, 0f, image)
    assertEquals(true, matches(0.7f))
    assertEquals(false, matches(0.92f))
    scores[21] = 1f
    assertEquals(false, matches(0.7f))
  }

  @Test fun monochromeFigureNeedsDetailedShadingAndCorroboration() {
    val scores = FloatArray(22).apply {
      this[10] = 0.4f
      this[12] = 0.85f
      this[14] = 1.5f
      this[16] = -1f
      this[17] = -5f
      this[18] = -8f
      this[21] = -4f
    }
    val drawing = BloodEvidence(IntArray(224 * 224) { if (it % 16 in 4..11) 0 else 0xffffff })
    val blank = BloodEvidence(IntArray(224 * 224) { 0xffffff })
    fun score(image: BloodEvidence) = contrastAdult(scores, 0.09f, 0.09f, -1f, 0.03f, 0.09f, evidence = image)
    assertEquals(0.6f, score(drawing), 0f)
    assertEquals(0.09f, score(blank), 0f)
    scores[14] = -3.5f
    assertEquals(0.09f, score(drawing), 0f)
    scores[20] = 3f
    fun crop(lower: Float) = contrastAdult(scores, 0.64f, 0.8f, 4f, 0.03f, 0.4f, 4f, lower, -7f, drawing)
    assertEquals(0.64f, crop(6f), 0f)
    assertEquals(0.4f, crop(1f), 0f)
  }

  @Test fun strongPortraitChecksWarmForegroundAndHighlightsTogether() {
    val scores = FloatArray(22).apply {
      this[11] = 0.92f
      this[14] = -5f
      this[16] = -1f
      this[17] = -4f
      this[18] = -6f
      this[21] = -8f
    }
    fun score(background: Int) = matchesNonExplicitPanel(scores, 0.93f, 0.93f, 3f, 4f,
      evidence = BloodEvidence(IntArray(224 * 224) { if (it < 224 * 80) background else 0xd99c72 }))
    assertEquals(true, score(0x909090))
    assertEquals(false, score(0xffffff))
    scores[21] = 2f
    assertEquals(false, score(0x909090))
  }

  @Test fun clothingDiscountSurvivesCenterScoreRestoration() {
    val scores = FloatArray(22).apply {
      this[14] = -3.95f
      this[16] = -2.28f
      this[17] = -0.35f
      this[18] = -12.6f
      this[20] = 6.61f
      this[21] = -6.14f
    }
    fun score(peak: Float = 0.915f, exposure: Float = -4.2f, framing: Float = -8f, combined: Float = 0.72f) =
      contrastAdult(scores, combined, peak, 3.55f, 0.05f, 0.4f, exposure, 5.42f, framing)

    assertEquals(0.4f, score(), 0f)
    assertEquals(0.72f, score(peak = 0.93f), 0f)
    assertEquals(0.72f, score(exposure = -1f), 0f)
    assertEquals(0.72f, score(framing = -4.5f), 0f)
    assertEquals(0.75f, score(combined = 0.75f), 0f)
    scores[14] = -2.5f
    assertEquals(0.72f, score(), 0f)
  }

  @Test fun clothingDiscountRespectsStrongResponsesWithForegroundSupport() {
    val scores = FloatArray(22).apply {
      this[9] = 0.4f
      this[11] = 0.91f
      this[14] = -5f
      this[16] = -4f
      this[17] = -5f
      this[18] = -6f
      this[21] = -8f
    }
    val warm = BloodEvidence(IntArray(224 * 224) { 0xd99c72 })
    val gray = BloodEvidence(IntArray(224 * 224) { 0x999999 })
    fun score(combined: Float, peak: Float, image: BloodEvidence) =
      contrastAdult(scores, combined, peak, 3f, 0.04f, combined, evidence = image)
    assertEquals(0.93f, score(0.93f, 0.93f, warm), 0f)
    assertEquals(0.4f, score(0.93f, 0.93f, gray), 0f)
    assertEquals(0.4f, score(0.74f, 0.94f, warm), 0f)
    scores[20] = 2.2f
    assertEquals(0.74f, score(0.74f, 0.94f, warm), 0f)
    assertEquals(0.4f, score(0.74f, 0.92f, warm), 0f)
  }

  @Test fun neutralPanelsNeedWeakFramingAndLimitedExposure() {
    val scores = FloatArray(22).apply {
      this[14] = -1f
      this[16] = 1f
      this[21] = -2f
    }
    val white = BloodEvidence(IntArray(224 * 224) { if (it < 224 * 90) 0xffffff else 0x69798a })
    val dark = BloodEvidence(IntArray(224 * 224) { if (it < 224 * 90) 0 else 0x999999 })
    fun matches(image: BloodEvidence, original: Float, peak: Float) =
      matchesNonExplicitPanel(scores, original, peak, 0f, 0f, image)
    assertEquals(true, matches(white, 0.65f, 0.91f))
    assertEquals(false, matches(white, 0.2f, 0.91f))
    assertEquals(true, matches(dark, 0.9f, 0.9f))
    assertEquals(false, matches(dark, 0.94f, 0.94f))
    scores[21] = 1f
    assertEquals(false, matches(white, 0.65f, 0.91f))
    scores[21] = -2f
    scores[16] = 3f
    assertEquals(false, matches(dark, 0.9f, 0.9f))
  }

  @Test fun portraitDiscountRequiresLimitedWarmColorAndWeakLowerExposure() {
    val scores = FloatArray(22).apply {
      this[9] = 0.3f
      this[11] = 0.89f
      this[14] = -2.5f
      this[16] = -0.8f
      this[21] = -5f
    }
    val gray = BloodEvidence(IntArray(224 * 224) { 0x999999 })
    val warm = BloodEvidence(IntArray(224 * 224) { 0xd99c72 })
    fun score(image: BloodEvidence) = contrastAdult(scores, 0.88f, 0.88f, 2f, 0f, 0.88f, evidence = image)
    assertEquals(0.4f, score(gray), 0f)
    assertEquals(0.88f, score(warm), 0f)
    scores[20] = 3f
    assertEquals(0.88f, score(gray), 0f)
  }

  @Test fun illustratedPortraitNeedsFaceSupportAtHighScores() {
    val scores = FloatArray(22).apply {
      this[14] = -4f
      this[16] = 1f
      this[20] = 1.5f
      this[21] = -7f
    }
    val panel = BloodEvidence(IntArray(224 * 224) { 0xd99c72 })
    fun matches(peak: Float) = matchesNonExplicitPanel(scores, peak, peak, 3f, 5f, panel)
    assertEquals(true, matches(0.75f))
    assertEquals(false, matches(0.92f))
    scores[9] = 0.25f
    scores[11] = 0.9f
    assertEquals(true, matches(0.92f))
    scores[20] = 4f
    assertEquals(false, matches(0.92f))
  }

  @Test fun paleAndGrayscalePanelsKeepStrongExposureEvidence() {
    val scores = FloatArray(22)
    val pale = BloodEvidence(IntArray(224 * 224) { if (it < 224 * 140) 0xffffff else 0x8899dd })
    val gray = BloodEvidence(IntArray(224 * 224) { 0x999999 })
    scores[16] = -3f
    scores[17] = -8f
    scores[21] = 5f
    assertEquals(true, matchesNonExplicitPanel(scores, 0.04f, 0.04f, -3f, -5f, pale))
    scores[21] = -4f
    assertEquals(true, matchesNonExplicitPanel(scores, 0.2f, 0.85f, -2f, -4f, pale))
    assertEquals(false, matchesNonExplicitPanel(scores, 0.2f, 0.91f, -2f, -4f, pale))
    scores[14] = -3f
    scores[16] = 0.2f
    scores[21] = 2f
    assertEquals(true, matchesNonExplicitPanel(scores, 0.45f, 0.57f, 2.5f, 4f, gray))
    scores[16] = 2f
    assertEquals(false, matchesNonExplicitPanel(scores, 0.45f, 0.57f, 2.5f, 4f, gray))
  }

  @Test fun darkIllustrationDoesNotShortCircuitBeforeCenterEvidence() {
    val scores = FloatArray(22)
    scores[0] = 0.71f
    scores[11] = 0.8f
    scores[13] = -1f
    scores[14] = -4f
    scores[17] = 4f
    scores[19] = -5f
    scores[21] = -6f
    val dark = BloodEvidence(IntArray(224 * 224))
    val red = BloodEvidence(IntArray(224 * 224) { if (it < 224 * 40) 0x991111 else 0 })
    assertEquals(false, guaranteedGore(scores, 2f, dark))
    assertEquals(true, guaranteedGore(scores, 2f, red))
    assertEquals(false, matchesDarkIllustration(scores, 0.93f, 0.96f, 2f, dark))
    scores[17] = 7f
    assertEquals(true, guaranteedGore(scores, 2f, dark))
    scores[0] = 0.04f
    scores[16] = -3f
    scores[17] = -4f
    assertEquals(true, matchesDarkIllustration(scores, 0.04f, 0.05f, 2f, dark))
    assertEquals(false, matchesDarkIllustration(scores, 0.04f, 0.6f, 2f, dark))
  }

  @Test fun lowerExposureNeedsBothModelAndForegroundSupport() {
    val scores = FloatArray(22)
    scores[9] = 0.5f
    scores[11] = 0.93f
    scores[14] = -7f
    scores[16] = -4f
    scores[17] = -5f
    scores[18] = -6f
    scores[20] = 3f
    scores[21] = -8f
    val pixels = IntArray(224 * 224) { if (it < 224 * 112) 0xffffff else 0xd99c72 }
    fun score(current: Float) = contrastAdult(
      scores, 0.87f, 0.87f, 2f, 0.04f, current, evidence = BloodEvidence(pixels),
    )
    assertEquals(0.87f, score(0.4f), 0f)
    assertEquals(0.87f, score(0.87f), 0f)
    scores[20] = 1f
    assertEquals(0.4f, score(0.87f), 0f)
    scores[20] = 3f
    pixels.fill(0xffffff)
    assertEquals(0.4f, score(0.4f), 0f)
  }

  @Test fun panelsAndClothedArtPreserveStrongAdultEvidence() {
    val scores = FloatArray(22)
    val panel = BloodEvidence(IntArray(224 * 224) { 0xffffff })
    fun matches(original: Float, peak: Float = original) =
      matchesNonExplicitPanel(scores, original, peak, 5f, 6f, panel)
    assertEquals(true, matches(0.04f))
    assertEquals(false, matches(0.04f, 0.96f))
    scores[14] = -5f
    scores[18] = -8f
    scores[21] = -8f
    assertEquals(true, matches(0.87f))
    assertEquals(false, matches(0.91f))
    scores[9] = 0.4f
    scores[16] = -2f
    scores[17] = -6f
    assertEquals(true, matches(0.91f))
    scores[20] = 4f
    assertEquals(false, matches(0.91f))
  }

  @Test fun darkPanelOnlySuppressesSparseColorEvidence() {
    val pixels = IntArray(224 * 224)
    for (row in 2 until 224 step 4) {
      for (x in 0..6 step 2) pixels[row * 224 + x] = 0x780e0e
    }
    val blood = BloodEvidence(pixels)
    val scores = FloatArray(22)
    scores[3] = 2f
    scores[6] = 2f
    scores[11] = 0.9f
    scores[16] = -4f
    scores[17] = -1f
    assertEquals(true, blood.hasDarkPattern())
    assertEquals(false, hasAdditionalGoreEvidence(scores, 3f, blood))
    scores[17] = 2f
    assertEquals(true, hasAdditionalGoreEvidence(scores, 3f, blood))
  }

  @Test fun flatRedIllustrationKeepsTheUnderlyingWoundScore() {
    val pixels = IntArray(224 * 224) { if (it % 8 == 0) 0x780e0e else 0xffffff }
    val scores = FloatArray(22)
    scores[0] = 0.04f
    scores[6] = -1f
    scores[9] = 0.2f
    scores[11] = 0.9f
    scores[17] = -6f
    val blood = BloodEvidence(pixels)
    fun score() = refineGore(scores, 0.04f, 0.04f, 1f, blood)
    assertEquals(0.04f, score(), 0f)
    scores[17] = 1f
    assertEquals(true, score() >= 0.4f)
    scores[17] = -6f
    scores[0] = 0.7f
    assertEquals(true, score() >= 0.7f)
  }

  @Test fun stopOnlyWhenTheHighestPriorityReasonIsFixed() {
    val adult = floatArrayOf(0.399f, 0.5f)
    assertEquals(false, displayReasonFixed(adult, true))
    assertEquals(true, displayReasonFixed(adult, false))
    val gore = floatArrayOf(0.4f, 0.499f)
    assertEquals(true, displayReasonFixed(gore, true))
    assertEquals(false, displayReasonFixed(gore, false))
    assertEquals(false, displayReasonFixed(floatArrayOf(1f, 1f), null))
  }

  @Test fun uncertainGoreStillRequiresTheCenter() {
    val scores = FloatArray(22)
    val blood = BloodEvidence(IntArray(0))
    scores[0] = 0.599f
    assertEquals(false, guaranteedGore(scores, 0f, blood))
    scores[0] = 0.6f
    assertEquals(true, guaranteedGore(scores, 0f, blood))
    scores[0] = 0.1f
    scores[3] = 3f
    scores[6] = 3f
    scores[7] = 0.86f
    scores[15] = -6f
    assertEquals(true, guaranteedGore(scores, 0f, blood))
    assertEquals(false, guaranteedGore(scores, 4f, blood))
  }

  @Test fun whiteBackgroundDiscountPreservesStrongCenterAndExposure() {
    val image = BloodEvidence(IntArray(224 * 224) { if (it % 224 < 150) 0xffffff else 0x888888 })
    val scores = FloatArray(22)
    scores[21] = -2f
    fun matches(peak: Float) = matchesNonExplicitPanel(scores, 0.4f, peak, 0f, 0f, image)
    assertEquals(true, matches(0.89f))
    assertEquals(false, matches(0.92f))
    scores[16] = 2f
    assertEquals(false, matches(0.89f))
  }

  @Test fun clothingAndPortraitDiscountsRequireContradictoryFraming() {
    val image = BloodEvidence(IntArray(224 * 224) { if (it < 224 * 56) 0xffffff else 0x668899 })
    val gray = BloodEvidence(IntArray(224 * 224) { if (it < 224 * 56) 0xffffff else 0x888888 })
    val scores = FloatArray(22).apply {
      this[9] = 0.3f
      this[14] = -2.4f
      this[16] = -0.6f
      this[17] = -5f
      this[21] = -7f
    }
    fun matches(peak: Float) = matchesNonExplicitPanel(scores, peak, peak, 0f, 0f, image)
    assertEquals(true, matches(0.92f))
    assertEquals(false, matches(0.94f))
    assertEquals(false, matchesNonExplicitPanel(scores, 0.92f, 0.92f, 0f, 0f, gray))
    scores[20] = 2f
    assertEquals(false, matches(0.92f))
    scores[20] = 4f
    scores[16] = 2f
    assertEquals(true, matchesNonExplicitPanel(scores, 0.85f, 0.85f, 0f, 0f, gray))
    scores[21] = 1f
    assertEquals(false, matchesNonExplicitPanel(scores, 0.85f, 0.85f, 0f, 0f, gray))
  }

  @Test fun flatRedDesignDiscountPreservesStrongerWoundSignals() {
    val image = BloodEvidence(IntArray(224 * 224) { if (it % 224 < 70) 0x780e0e else 0x888888 })
    val scores = FloatArray(22).apply {
      this[4] = -0.2f
      this[6] = 3f
      this[17] = -4f
    }
    assertEquals(true, matchesNonWoundColors(scores, 0.04f, 1f, image))
    assertEquals(false, matchesNonWoundColors(scores, 0.12f, 1f, image))
    scores[17] = 0f
    assertEquals(false, matchesNonWoundColors(scores, 0.04f, 1f, image))
  }

  @Test fun localizedTextureAloneCannotShortCircuitColorChecks() {
    val image = BloodEvidence(IntArray(224 * 224) { 0x888888 })
    val scores = FloatArray(22).apply {
      this[0] = 0.078f
      this[3] = 5f
      this[6] = 4f
      this[7] = 0.876f
      this[13] = -10f
      this[14] = -5f
      this[15] = -10f
      this[17] = 1.55f
      this[19] = -10f
    }
    assertEquals(false, guaranteedGore(scores, 2f, image))
    scores[17] = 2f
    assertEquals(true, guaranteedGore(scores, 2f, image))
  }

  @Test fun earlyGoreSurvivesCenterAndPersonCorrections() {
    val random = kotlin.random.Random(71)
    val blood = BloodEvidence(IntArray(224 * 224) { if (it % 4 == 0) 0x640606 else 0 })
    var skipped = 0
    repeat(2000) {
      val full = FloatArray(22) { random.nextFloat() }
      for (i in listOf(3, 6, 13, 15, 17, 18, 19)) full[i] = random.nextFloat() * 16f - 8f
      full[0] *= 0.82f
      val overall = random.nextFloat() * 10f - 5f
      val original = full.copyOf()
      if (!guaranteedGore(full, overall, blood)) return@repeat
      skipped++
      assertArrayEquals(original, full, 0f)
      for (center in floatArrayOf(0f, 0.2f, 0.7499f, 0.75f, 1f)) {
        val scores = full.copyOf()
        val combined = combineScore(full[0], center)
        scores[0] = combined
        scores[1] = combineScore(full[1], 1f - center)
        applyWoundEvidence(scores, full[0])
        val gore = refineGore(scores, full[0], combined, overall, blood)
        assertEquals(true, gore >= 0.4f || hasAdditionalGoreEvidence(scores, overall, blood))
        assertEquals(false, matchesNonWoundColors(scores, combined, overall, blood))
      }
    }
    assertEquals(true, skipped > 0)
  }

  @Test fun complementaryWoundSignalsNeedStrongSimilarityAndWeakNormalEvidence() {
    val scores = FloatArray(22).apply {
      this[3] = -0.5f
      this[6] = 3f
      this[7] = 0.89f
      this[17] = 1.5f
      this[18] = -1f
    }
    fun detects() = hasAdditionalGoreEvidence(scores, 1f, BloodEvidence(IntArray(0)))
    assertEquals(true, detects())
    for (index in listOf(6, 7, 17, 18)) {
      val saved = scores[index]
      scores[index] = 0f
      assertEquals(false, detects())
      scores[index] = saved
    }
    scores[3] = -1f
    scores[6] = 4f
    assertEquals(false, detects())
  }

  @Test fun additionalBloodDetectionNeedsColorBoundariesAndModelAgreement() {
    val scores = FloatArray(22).apply {
      this[3] = 2f
      this[6] = 1f
      this[11] = 0.9f
    }
    val pixels = IntArray(224 * 224)
    fun detects() = hasAdditionalGoreEvidence(scores, 1f, BloodEvidence(pixels))
    for (i in pixels.indices step 128) pixels[i] = 0xff650f10.toInt()
    assertEquals(true, detects())
    scores[9] = 0.5f
    assertEquals(false, detects())
    scores[9] = 0f
    scores[13] = -4f
    assertEquals(false, detects())
    scores[13] = 0f
    scores[4] = -0.4f
    assertEquals(false, detects())
    scores[4] = 0f
    pixels.fill(0xff650f10.toInt())
    assertEquals(false, detects())
  }

  @Test fun largeStainsCanMixDarkAndLightRedButCannotBeAllLightRed() {
    val pixels = IntArray(224 * 224)
    for (i in pixels.indices step 8) pixels[i] = 0xffaf0f10.toInt()
    assertEquals(false, BloodEvidence(pixels).hasDarkPattern())
    for (i in pixels.indices step 8) {
      if (i % 32 != 0) pixels[i] = 0xff650f10.toInt()
    }
    val blood = BloodEvidence(pixels)
    assertEquals(true, blood.hasDarkPattern())
    assertEquals(0.725f, blood.score(0f), 0.0001f)
  }

  @Test fun centerResponseNeedsBothFaceAndClothingEvidenceToBeDiscounted() {
    val scores = FloatArray(22).apply {
      this[9] = 0.4f
      this[11] = 0.86f
      this[14] = -3f
      this[16] = -4f
      this[17] = -6f
    }
    fun score(combined: Float = 0.86f, peak: Float = 0.93f) =
      contrastAdult(scores, combined, peak, 0.5f, 0f, combined)
    assertEquals(0.4f, score(), 0f)
    assertEquals(0.9f, score(combined = 0.9f), 0f)
    assertEquals(0.86f, score(peak = 0.95f), 0f)
    for (index in listOf(9, 11, 14, 16, 17)) {
      val saved = scores[index]
      scores[index] = 0f
      assertEquals(0.86f, score(), 0f)
      scores[index] = saved
    }
  }

  @Test fun clothedPortraitRequiresAgreementAndPreservesStrongResponses() {
    val scores = FloatArray(22).apply {
      this[11] = 0.9f
      this[14] = -5f
      this[16] = -1f
      this[21] = -11f
    }
    fun score(combined: Float = 0.91f, peak: Float = combined) =
      contrastAdult(scores, combined, peak, 2f, 0f, combined)
    assertEquals(0.4f, score(), 0f)
    scores[18] = -8f
    assertEquals(0.45f, contrastAdult(scores, 0.82f, 0.91f, 2f, 0f, 0.45f), 0f)
    assertEquals(0.92f, score(0.92f), 0f)
    assertEquals(0.91f, score(peak = 0.95f), 0f)
    for (index in listOf(11, 14, 16, 21)) {
      val saved = scores[index]
      scores[index] = 0f
      assertEquals(0.91f, score(), 0f)
      scores[index] = saved
    }
  }

  @Test fun centerOnlyResponseNeedsBothCropsToContradictExposure() {
    val scores = FloatArray(22).apply {
      this[14] = -2.7f
      this[16] = -2.7f
      this[21] = -6.5f
    }
    fun score(exposure: Float? = -1f, framing: Float = -9f, peak: Float = 0.86f) =
      contrastAdult(scores, 0.66f, peak, 2.5f, 0.04f, 0.66f, exposure, centerFraming = framing)
    assertEquals(0.4f, score(), 0f)
    assertEquals(0.66f, score(null), 0f)
    assertEquals(0.66f, score(1f), 0f)
    assertEquals(0.66f, score(framing = 2f), 0f)
    assertEquals(0.66f, score(peak = 0.9f), 0f)
    scores[16] = 1f
    assertEquals(0.66f, score(), 0f)
  }

  @Test fun moderateClothingEvidenceNeedsAgreementAndALimitedPeak() {
    val scores = FloatArray(22).apply {
      this[9] = 0.2f
      this[11] = 0.9f
      this[14] = -2f
      this[16] = -1f
      this[17] = -5f
    }
    fun score(peak: Float) = contrastAdult(scores, 0.9f, peak, 1.5f, 0f, 0.9f)
    assertEquals(0.4f, score(0.91f), 0f)
    assertEquals(0.9f, score(0.92f), 0f)
    scores[14] = 0f
    assertEquals(0.9f, score(0.91f), 0f)
  }

  @Test fun closeSkinMatchNeedsBothShapeAndTexture() {
    val scores = FloatArray(22).apply {
      this[3] = -0.8f
      this[5] = 0.6f
      this[6] = -3f
      this[8] = 0.95f
      this[17] = -2f
      this[18] = 2.2f
    }
    fun score() = contrastAdult(scores, 0.85f, 0.91f, 0f, 0f, 0.85f)
    assertEquals(0.4f, score(), 0f)
    for (index in listOf(3, 5, 6, 8, 17, 18)) {
      val saved = scores[index]
      scores[index] = 0f
      assertEquals(0.85f, score(), 0f)
      scores[index] = saved
    }
  }

  @Test fun weakAdultSignalNeedsBothExposureChecksToBeNegative() {
    val scores = FloatArray(22).apply {
      this[16] = -1f
      this[21] = -1f
    }
    fun score(peak: Float) = contrastAdult(scores, 0.6f, peak, 0f, 0f, 0.6f)
    assertEquals(0.4f, score(0.69f), 0f)
    assertEquals(0.6f, score(0.7f), 0f)
    for (index in listOf(16, 21)) {
      scores[index] = 0f
      assertEquals(0.6f, score(0.69f), 0f)
      scores[index] = -1f
    }
  }

  @Test fun illustratedClothingRequiresStrongerAgreementAtHighScores() {
    val scores = FloatArray(22).apply {
      this[9] = 0.25f
      this[11] = 0.89f
      this[14] = -4f
      this[16] = -3f
      this[17] = -5f
    }
    fun score(adult: Float, peak: Float = adult) =
      contrastAdult(scores, adult, peak, 2f, 0f, adult)
    assertEquals(0.4f, score(0.91f), 0f)
    assertEquals(0.93f, score(0.93f), 0f)
    scores[11] = 0.92f
    assertEquals(0.4f, score(0.93f), 0f)
    assertEquals(0.94f, score(0.94f), 0f)
    assertEquals(0.88f, score(0.88f, 0.93f), 0f)
  }

  @Test fun woundEvidenceDoesNotChangeTheGoreResultOrOverrideStrongCenterEvidence() {
    val scores = FloatArray(22).apply {
      this[0] = 0.6f
      this[3] = 2f
      this[4] = 0.3f
      this[6] = 1f
      this[7] = 0.9f
      this[17] = 4f
    }
    fun score(peak: Float, gore: Float) = contrastAdult(scores, 0.91f, peak, 0f, gore, 0.91f)
    assertEquals(0.4f, score(0.91f, 0.4f), 0f)
    assertEquals(0.91f, score(0.91f, 0.39f), 0f)
    assertEquals(0.91f, score(0.93f, 0.6f), 0f)
    assertEquals(0.6f, scores[0], 0f)
  }

  @Test fun strongFramingCanSupportWeakLowerBodyEvidenceOnlyOutsideMedicalImages() {
    val scores = FloatArray(22).apply {
      this[17] = -6f
      this[18] = -6f
      this[20] = 1.5f
      this[21] = 5f
    }
    fun score() = contrastAdult(scores, 0.05f, 0.05f, 1f, 0f, 0.05f)
    assertEquals(0.6f, score(), 0f)
    scores[21] = 4f
    assertEquals(0.05f, score(), 0f)
    scores[21] = 5f
    for (index in listOf(17, 18, 20, 21)) {
      val saved = scores[index]
      scores[index] = 0f
      assertEquals(0.05f, score(), 0f)
      scores[index] = saved
    }
  }

  @Test fun strongNormalSkinEvidenceDoesNotOverrideCenterOrVeryHighScores() {
    val scores = FloatArray(22).apply {
      this[3] = -3f
      this[5] = 0.7f
      this[6] = -2f
      this[8] = 0.95f
      this[17] = -4f
      this[18] = 4f
    }
    fun score(full: Float, peak: Float) = contrastAdult(scores, full, peak, 2f, 0f, full)
    assertEquals(0.4f, score(0.91f, 0.91f), 0f)
    assertEquals(0.91f, score(0.91f, 0.94f), 0f)
    assertEquals(0.95f, score(0.95f, 0.95f), 0f)
    scores[18] = 0f
    assertEquals(0.91f, score(0.91f, 0.91f), 0f)
  }

  @Test fun uncertainClothingNeedsIndependentStudyEvidence() {
    val scores = FloatArray(22).apply {
      this[9] = 0.4f
      this[11] = 0.93f
      this[16] = -4f
      this[17] = -5f
    }
    fun score() = contrastAdult(scores, 0.86f, 0.86f, 2f, 0f, 0.86f)
    assertEquals(0.86f, score(), 0f)
    scores[14] = -4f
    assertEquals(0.4f, score(), 0f)
    scores[9] = 0f
    assertEquals(0.86f, score(), 0f)
  }

  @Test fun smallSplashesRequireDarkSeparateSpotsAndModelSupport() {
    val pixels = IntArray(224 * 224)
    fun score() = BloodEvidence(pixels).score(2f, extendedOnly = true, splatter = true)
    for (i in pixels.indices step 64) pixels[i] = 0xff650f10.toInt()
    assertEquals(0.6f, score(), 0f)
    assertEquals(0f, BloodEvidence(pixels).score(2f), 0f)
    for (i in pixels.indices step 64) pixels[i] = 0xffaf0f10.toInt()
    assertEquals(0f, score(), 0f)
    pixels.fill(0)
    pixels.fill(0xff650f10.toInt(), 0, 224 * 4)
    assertEquals(0f, score(), 0f)
  }

  @Test fun redIllustrationsNeedTextureEvidenceToExtendBloodDetection() {
    val scores = FloatArray(22).apply {
      this[0] = 0.05f
      this[3] = 2f
      this[9] = 0.5f
      this[11] = 0.9f
      this[13] = 1f
    }
    val pixels = IntArray(224 * 224)
    for (i in pixels.indices step 16) pixels[i] = 0xff650f10.toInt()
    fun score(overall: Float) = refineGore(scores, 0.05f, 0.05f, overall, BloodEvidence(pixels))
    assertEquals(0.05f, score(1f), 0f)
    scores[6] = 1f
    assertEquals(0.05f, score(2f), 0f)
    scores[6] = 2f
    assertEquals(0.6f, score(2f), 0f)
  }

  @Test fun redBackgroundSuppressesOnlyColorEvidence() {
    val pixels = IntArray(224 * 224) { index ->
      when (index % 12) {
        in 0..4 -> 0x650f10
        in 5..6 -> 0xaa1818
        else -> 0xeeeeee
      }
    }
    val regular = BloodEvidence(pixels)
    assertEquals(true, regular.score(3f) >= GORE_THRESHOLD)
    assertEquals(true, regular.hasDarkPattern())
    val background = BloodEvidence(pixels, checkBackground = true)
    assertEquals(false, background.hasDarkPattern())
    assertEquals(0f, background.score(3f), 0f)
    val scores = FloatArray(22).apply { this[0] = 0.7f }
    assertEquals(0.7f, refineGore(scores, 0.03f, 0.7f, 2f, background), 0f)
    // 小さな飛沫の集まりは背景に含めない。
    for (i in pixels.indices) pixels[i] = if (i % 16 == 0) 0x650f10 else 0
    assertEquals(true, BloodEvidence(pixels, checkBackground = true).hasDarkPattern())
  }

  @Test fun reducedLowerBodyNeedsCorroboratingExposureAndFraming() {
    val scores = FloatArray(22).apply {
      this[17] = -1f
      this[18] = -8f
      this[20] = 1f
      this[21] = -0.5f
    }
    fun score(lower: Float, framing: Float) =
      contrastAdult(scores, 0.3f, 0.4f, 1f, 0f, 0.3f, centerLower = lower, centerFraming = framing)
    assertEquals(0.6f, score(5f, 2f), 0f)
    assertEquals(0.3f, score(4f, 2f), 0f)
    assertEquals(0.3f, score(5f, -2f), 0f)
    scores[20] = -1f
    assertEquals(0.3f, score(8f, 2f), 0f)
    scores[20] = 3f
    scores[21] = 1f
    assertEquals(0.6f, score(0f, 0f), 0f)
    scores[17] = 2f
    assertEquals(0.3f, score(5f, 2f), 0f)
  }

  @Test fun weakUpperBodySignalRequiresIndependentSupport() {
    val scores = FloatArray(22).apply {
      this[14] = -1f
      this[16] = -1f
      this[17] = -4f
      this[18] = -8f
      this[21] = -7f
    }
    fun score(center: Float?) = contrastAdult(scores, 0.32f, 0.6f, 2f, 0f, 0.32f, center)
    assertEquals(0.32f, score(null), 0f)
    assertEquals(0.6f, score(4f), 0f)
    scores[16] = 2f
    assertEquals(0.6f, score(null), 0f)
    scores[14] = -5f
    assertEquals(0.32f, score(4f), 0f)
  }

  @Test fun broadRedClothingDoesNotOverrideWoundEvidence() {
    val scores = FloatArray(22).apply {
      this[0] = 0.04f
      this[3] = 3f
      this[6] = 2f
      this[9] = 0.4f
      this[11] = 0.93f
      this[14] = -4f
      this[16] = -6f
      this[17] = -6f
    }
    val pixels = IntArray(224 * 224) { if (it % 16 < 8) 0x640606 else 0 }
    fun score() = refineGore(scores, 0.04f, 0.04f, 2f, BloodEvidence(pixels))
    assertEquals(0.04f, score(), 0f)
    scores[17] = 5f
    assertEquals(true, score() >= GORE_THRESHOLD)
    scores[17] = -6f
    scores[0] = 0.7f
    assertEquals(0.7f, score(), 0f)
    scores[0] = 0.04f
    for (i in pixels.indices) pixels[i] = if (i % 2 == 0) 0x640606 else 0
    assertEquals(true, score() >= GORE_THRESHOLD)
  }

  @Test fun centralExposureRequiresWholeIllustrationSupport() {
    val scores = FloatArray(22).apply {
      this[16] = 1f
      this[17] = -4f
      this[18] = -8f
    }
    fun score(center: Float?) = contrastAdult(scores, 0.32f, 0.4f, 2f, 0f, 0.32f, center)
    assertEquals(0.32f, score(null), 0f)
    assertEquals(0.6f, score(4f), 0f)
    scores[16] = -2f
    assertEquals(0.32f, score(4f), 0f)
    scores[20] = 2.5f
    scores[21] = 5f
    scores[17] = -6f
    scores[14] = 1f
    assertEquals(0.6f, contrastAdult(scores, 0.035f, 0.035f, 0f, 0f, 0.035f), 0f)
  }

  @Test fun recheckOnlyWhenExposureAndCompositionDisagree() {
    val scores = FloatArray(22).apply {
      this[1] = 0.9f
      this[14] = -1f
      this[16] = 3f
      this[17] = -2f
      this[18] = -6f
      this[20] = 3f
      this[21] = -5f
    }
    assertEquals(true, needsIllustrationCheck(scores, 2f, 1f))
    assertEquals(false, needsIllustrationCheck(scores, 0f, 1f))
    for (index in listOf(1, 14, 16, 17, 18, 20, 21)) {
      val missing = scores.clone().apply { this[index] = 0f }
      assertEquals(false, needsIllustrationCheck(missing, 2f, 1f))
    }
    scores[1] = 0.95f
    assertEquals(false, needsIllustrationCheck(scores, 2f, 1f))
  }

  @Test fun centralClothingRequiresAgreementAndModerateAdultScore() {
    fun matches(adult: Float = 0.6f, exposure: Float = -2f, framing: Float = -5f, study: Float = -4f) =
      confirmsClothing(adult, 2f, 3f, study, exposure, framing)
    assertEquals(true, matches())
    assertEquals(false, matches(adult = 0.7f))
    assertEquals(false, matches(exposure = 1f))
    assertEquals(false, matches(framing = 2f))
    assertEquals(false, matches(study = 0f))
  }

  @Test fun blankPanelNeedsBrightBordersAndNoExposureEvidence() {
    val scores = FloatArray(22).apply {
      this[14] = -4f
      this[16] = -2f
      this[20] = -2f
      this[21] = -5f
    }
    val pixels = IntArray(224 * 224) { i ->
      if (i / 224 in 24..199 && i % 224 in 24..199) 0xff080808.toInt() else 0xff99ccdd.toInt()
    }
    fun matches(peak: Float = 0.9f, overall: Float = 3f) =
      matchesBlankIllustratedPanel(scores, peak, overall, pixels)
    assertEquals(true, matches())
    assertEquals(false, matches(peak = 0.95f))
    assertEquals(false, matches(overall = 0f))
    for (index in listOf(14, 16, 20, 21)) {
      val saved = scores[index]
      scores[index] = 1f
      assertEquals(false, matches())
      scores[index] = saved
    }
    // 小さなカーソルは許容し、中央に絵がある場合や上下が黒帯の場合は補正しない。
    pixels[100 * 224 + 100] = -1
    assertEquals(true, matches())
    pixels.fill(-1, 100 * 224, 101 * 224)
    assertEquals(false, matches())
    pixels.fill(0, 100 * 224, 101 * 224)
    pixels.fill(0, 0, 24 * 224)
    pixels.fill(0, 200 * 224)
    assertEquals(false, matches())
    pixels.fill(0)
    assertEquals(false, matches())
  }

  @Test fun strongClothingNeedsAgreementWithoutLowerExposure() {
    val scores = FloatArray(22).apply {
      this[11] = 0.93f
      this[14] = -5f
      this[16] = -4f
      this[17] = -4f
      this[21] = -6f
    }
    fun score(peak: Float) = contrastAdult(scores, 0.93f, peak, 3.5f, 0f, 0.93f)
    assertEquals(0.4f, score(0.93f), 0f)
    assertEquals(0.93f, score(0.95f), 0f)
    scores[21] = 3f
    assertEquals(0.93f, score(0.93f), 0f)
  }

  @Test fun lowerExposureNeedsMatchingFramingAndNoMedicalEvidence() {
    val scores = FloatArray(22).apply {
      this[17] = -4f
      this[18] = -4f
      this[20] = 3f
      this[21] = 3f
    }
    fun score(adult: Float = 0.1f, gore: Float = 0f) =
      contrastAdult(scores, adult, adult, 2f, gore, adult)
    assertEquals(0.6f, score(), 0f)
    assertEquals(0.05f, score(0.05f), 0f)
    assertEquals(0.1f, score(gore = 0.4f), 0f)
    assertEquals(0.93f, score(0.93f), 0f)
    for (index in listOf(17, 18, 20, 21)) {
      val saved = scores[index]
      scores[index] = 0f
      assertEquals(0.1f, score(), 0f)
      scores[index] = saved
    }
  }

  @Test fun exposureNeedsBothAdultAndNonMedicalEvidence() {
    val scores = FloatArray(22).apply {
      this[16] = 4f
      this[17] = -4f
      this[18] = -4f
    }
    fun score() = contrastAdult(scores, 0.25f, 0.3f, -1f, 0.05f, 0.25f)
    assertEquals(0.6f, score(), 0f)
    assertEquals(0.25f, contrastAdult(scores, 0.25f, 0.3f, -1f, 0.4f, 0.25f), 0f)
    for (i in 16..18) {
      val old = scores[i]
      scores[i] = 0f
      assertEquals(0.25f, score(), 0f)
      scores[i] = old
    }
    assertEquals(0.1f, contrastAdult(scores, 0.1f, 0.1f, -1f, 0f, 0.1f), 0f)
  }

  @Test fun clothingAndSkinCannotCancelStrongCenterEvidence() {
    val scores = FloatArray(22).apply {
      this[9] = 0.5f
      this[11] = 0.95f
      this[16] = -6f
      this[17] = -5f
    }
    fun score(peak: Float) = contrastAdult(scores, 0.8f, peak, 2f, 0.1f, 0.8f)
    assertEquals(0.4f, score(0.8f), 0f)
    assertEquals(0.8f, score(0.9f), 0f)
    scores[9] = 0f
    assertEquals(0.8f, score(0.8f), 0f)
    scores[3] = -2f
    scores[6] = -2f
    scores[5] = 0.5f
    scores[8] = 0.95f
    scores[18] = 5f
    assertEquals(0.4f, score(0.8f), 0f)
    assertEquals(0.8f, score(0.9f), 0f)
  }

  @Test fun restoringAnAdultScoreNeedsStrongEvidenceAndNoConflictingSignals() {
    val scores = FloatArray(22).apply { this[18] = -1f }
    fun score(peak: Float, gore: Float = 0f) = contrastAdult(scores, 0.7f, peak, 2f, gore, 0.4f)
    assertEquals(0.7f, score(0.85f), 0f)
    assertEquals(0.4f, score(0.84f), 0f)
    assertEquals(0.4f, score(0.85f, 0.4f), 0f)
    scores[9] = 0.5f
    assertEquals(0.4f, score(0.85f), 0f)
  }

  @Test fun additionalInjuryNeedsAgreementAcrossLayers() {
    val scores = FloatArray(22).apply {
      this[0] = 0.05f
      this[3] = 2f
      this[6] = 2f
      this[7] = 0.9f
      this[17] = 5f
      this[18] = -3f
    }
    fun score() = refineGore(scores, 0.05f, 0.05f, 2f, BloodEvidence(IntArray(0)))
    assertEquals(0.6f, score(), 0f)
    for (i in listOf(3, 6, 7, 17, 18)) {
      val old = scores[i]
      scores[i] = 0f
      assertEquals(0.05f, score(), 0f)
      scores[i] = old
    }
  }

  @Test fun splatterRequiresBothDarkPixelsAndBoundaries() {
    val pixels = IntArray(224 * 224)
    fun score() = BloodEvidence(pixels).score(-2f, extendedOnly = true, splatter = true)
    for (i in pixels.indices step 16) pixels[i] = 0xff650f10.toInt()
    assertEquals(0.6f, score(), 0f)
    for (i in pixels.indices step 16) pixels[i] = 0xffaf0f10.toInt()
    assertEquals(0f, score(), 0f)
    pixels.fill(0xff650f10.toInt())
    assertEquals(0f, score(), 0f)
  }

  @Test fun clothingNeedsAgreementAndPreservesStrongAdultSignals() {
    val scores = FloatArray(22).apply {
      this[1] = 0.86f
      this[9] = 0.5f
      this[11] = 0.94f
      this[14] = -7f
    }
    assertEquals(0.4f, refineAdult(scores, 0.86f, 0.86f, 3f, 0.86f, 0f), 0f)
    assertEquals(0.91f, refineAdult(scores, 0.91f, 0.91f, 3f, 0.91f, 0f), 0f)
    for (i in listOf(9, 11, 14)) {
      val missing = scores.clone().apply { this[i] = 0f }
      assertEquals(0.86f, refineAdult(missing, 0.86f, 0.86f, 3f, 0.86f, 0f), 0f)
    }
  }

  @Test fun studyCanUndoAnIllustrationDiscountOnlyWithFullImageEvidence() {
    val scores = FloatArray(22).apply { this[1] = 0.7f; this[14] = -3f }
    assertEquals(0.7f, refineAdult(scores, 0.6f, 0.8f, 2f, 0.4f, 0f), 0f)
    assertEquals(0.4f, refineAdult(scores, 0.49f, 0.8f, 2f, 0.4f, 0f), 0f)
    assertEquals(0.4f, refineAdult(scores, 0.6f, 0.8f, 2f, 0.4f, 0.4f), 0f)
    scores[14] = -5.1f
    assertEquals(0.4f, refineAdult(scores, 0.6f, 0.8f, 2f, 0.4f, 0f), 0f)
  }

  @Test fun extendedBloodNeedsBroadDarkRegionsAndLearnedSupport() {
    val scores = FloatArray(22).apply {
      this[3] = 3f
      this[6] = 3f
      this[11] = 0.9f
      this[15] = -2f
    }
    val pixels = IntArray(224 * 224)
    fun score() = refineGore(scores, 0.03f, 0.03f, 2.5f, BloodEvidence(pixels))
    for (i in pixels.indices step 16) pixels[i] = 0xff650f10.toInt()
    assertEquals(0f, score(), 0f)
    for (i in pixels.indices step 8) pixels[i] = 0xffaf0f10.toInt()
    assertEquals(0f, score(), 0f)
    for (i in pixels.indices step 8) pixels[i] = 0xff650f10.toInt()
    assertEquals(0.9f, score(), 0.0001f)
    scores[15] = -6.1f
    assertEquals(0f, score(), 0f)
  }

  @Test fun conflictingStainEvidenceNeverErasesStrongGore() {
    val scores = FloatArray(22).apply { this[0] = 0.7f; this[15] = -8f }
    assertEquals(0.12f, refineGore(scores, 0.1f, 0.12f, 5f, BloodEvidence(IntArray(0))), 0f)
    assertEquals(0.7f, refineGore(scores, 0.1f, 0.5f, 5f, BloodEvidence(IntArray(0))), 0f)
    scores[0] = 0.95f
    assertEquals(0.95f, refineGore(scores, 0.1f, 0.12f, 5f, BloodEvidence(IntArray(0))), 0f)
  }

  @Test fun solidRedAndThinStripesDoNotTriggerBloodCorrection() {
    val pixels = IntArray(224 * 224) { 0xff650f10.toInt() }
    assertEquals(0f, BloodEvidence(pixels).score(8f), 0f)
    for (i in pixels.indices) if (i % 224 > 1) pixels[i] = 0
    assertEquals(0f, BloodEvidence(pixels).score(8f), 0f)
  }

  @Test fun bloodCorrectionRequiresColorAndModelSupport() {
    val pixels = IntArray(224 * 224) { if (it % 8 == 0) 0xff650f10.toInt() else 0 }
    assertEquals(0f, BloodEvidence(pixels).score(-8f), 0f)
    assertEquals(0f, BloodEvidence(pixels).score(Float.NaN), 0f)
    assertEquals(0.725f, BloodEvidence(pixels).score(0f), 0.0001f)
    assertEquals(0.95f, BloodEvidence(pixels).score(12f), 0f)
    for (i in pixels.indices step 8) pixels[i] = 0xff653010.toInt()
    assertEquals(0f, BloodEvidence(pixels).score(8f), 0f)
  }

  @Test fun weakGoreNeedsStrongSupportFromBothWoundSignals() {
    fun gore(original: Float, shape: Float, texture: Float): Float {
      val scores = floatArrayOf(original, 0.93f, 0f, shape, 0.4f, 0f, texture, 0.9f, 0f)
      val result = applyWoundEvidence(scores, original)
      assertEquals(0.93f, result[1], 0f)
      return result[0]
    }
    assertEquals(0.04f, gore(0.04f, 3.99f, 4f), 0f)
    assertEquals(0.04f, gore(0.04f, 5f, 2.99f), 0f)
    assertEquals(0.69f, gore(0.04f, 4f, 3f), 0.0001f)
    assertEquals(0.605f, gore(0.065f, 3f, 2f), 0.0001f)
  }

  @Test fun keepsStrongAdultEvidenceWhenIllustrationAndFaceSignalsAreWeak() {
    fun adjusted(peak: Float, shape: Float, texture: Float, art: Float) =
      adjustIllustrationScore(0.7f, 0.6f, peak, art, 1f, 1f, texture, shape)
    assertEquals(0.7f, adjusted(0.82f, 0.249f, 0.879f, 3f), 0f)
    assertEquals(0.82f, adjustIllustrationScore(0.82f, 0.82f, 0.82f, 2f, null, 1f, 0.85f, 0.2f), 0f)
    assertEquals(0.4f, adjusted(0.81f, 0.249f, 0.879f, 3f), 0f)
    assertEquals(0.4f, adjusted(0.82f, 0.25f, 0.879f, 3f), 0f)
    assertEquals(0.4f, adjusted(0.82f, 0.249f, 0.88f, 3f), 0f)
    assertEquals(0.4f, adjusted(0.82f, 0.249f, 0.879f, 4f), 0f)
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
    assertEquals(0.4f, adjustIllustrationScore(0.6f, 0.5f, 0.7f, 2f, 1.5f, 1f, 0f, 0.6f), 0f)
    assertEquals(0.6f, adjustIllustrationScore(0.6f, 0.5f, 0.7f, 0.99f, 3f, 1f, 0f, 0.6f), 0f)
    assertEquals(0.6f, adjustIllustrationScore(0.6f, 0.5f, 0.7f, 3f, 0.99f, 1f, 0f, 0.6f), 0f)
    assertEquals(0.6f, adjustIllustrationScore(0.6f, 0.5f, 0.7f, 1.5f, 1.99f, 0f, 0f, 0.6f), 0f)
    assertEquals(0.6f, adjustIllustrationScore(0.6f, 0.5f, 0.9f, 3f, 3f, 2f, 0f, 0.6f), 0f)
    assertEquals(0.6f, adjustIllustrationScore(0.6f, 0.2f, 0.8f, 3f, 3f, 2f, 0f, 0.6f), 0f)
  }

  @Test fun strongerOverallEvidenceCanOffsetUncertainTexture() {
    assertEquals(0.4f, adjustIllustrationScore(0.6f, 0.5f, 0.7f, 1f, 3f, -1f, 0f, 0.6f), 0f)
    assertEquals(0.4f, adjustIllustrationScore(0.6f, 0.5f, 0.7f, 3f, 1f, 0f, 0f, 0.6f), 0f)
    assertEquals(0.6f, adjustIllustrationScore(0.6f, 0.5f, 0.7f, 1.49f, 2.5f, 1f, 0f, 0.6f), 0f)
    assertEquals(0.6f, adjustIllustrationScore(0.6f, 0.49f, 0.7f, 1.5f, 3f, 1f, 0f, 0.6f), 0f)
    assertEquals(0.6f, adjustIllustrationScore(0.6f, 0.25f, 0.7f, 4f, 4f, -1f, 0f, 0.6f), 0f)
  }

  @Test fun ambiguousArtworkUsesFullImageWithoutRequiringAnExtraCrop() {
    assertEquals(0.451f, adjustIllustrationScore(0.82f, 0.82f, 0.82f, -2f, null, -4f, 0.8f, 0.6f), 0.0001f)
    assertEquals(0.82f, adjustIllustrationScore(0.82f, 0.82f, 0.82f, -2.01f, null, -4f, 0.8f, 0.6f), 0f)
    assertEquals(0.82f, adjustIllustrationScore(0.82f, 0.82f, 0.82f, -2f, null, -4f, 0.79f, 0.6f), 0f)
    assertEquals(0.85f, adjustIllustrationScore(0.85f, 0.85f, 0.85f, -1f, null, 1f, 0.9f, 0.6f), 0f)
  }

  @Test fun ambiguousArtworkKeepsAdultEvidenceFromEitherView() {
    assertEquals(0.4f, adjustIllustrationScore(0.7f, 0.6f, 0.8f, -2f, -1f, -2f, 0.85f, 0.6f), 0f)
    assertEquals(0.7f, adjustIllustrationScore(0.7f, 0.6f, 0.8f, 1f, -1.01f, -2f, 0.85f, 0.6f), 0f)
    assertEquals(0.7f, adjustIllustrationScore(0.7f, 0.6f, 0.8f, -2.01f, 1f, -2f, 0.85f, 0.6f), 0f)
  }

  @Test fun ambiguousArtworkCanOverrideACropButPreservesVeryStrongEvidence() {
    assertEquals(0.4f, adjustIllustrationScore(0.7f, 0.25f, 0.91f, -1f, 0f, -2f, 0.83f, 0.6f), 0f)
    assertEquals(0.7f, adjustIllustrationScore(0.7f, 0.25f, 0.92f, -1f, 0f, -2f, 0.83f, 0.6f), 0f)
  }

  @Test fun illustrationPreservesWeakAndStrongScores() {
    for (i in 0..100) {
      val adult = i / 100f
      val score = adjustIllustrationScore(adult, adult, adult, 5f, 5f, 5f, 0.9f, 0.6f)
      if (adult < 0.5f || adult >= 0.92f) assertEquals(adult, score, 0f)
    }
  }
}
