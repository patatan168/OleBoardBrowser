package expo.modules.androidanimatedimage

import org.junit.Assert.assertEquals
import org.junit.Test

/** Android側でも共有規則の欠損・破損値・固定値・範囲補正を検証する。 */
class MediaCachePolicyTest {
  @Test fun defaultsAndFixedCapacity() {
    val normalized = MediaCachePolicy.normalize(emptyMap<String, Any>())
    assertEquals(mapOf("imageMb" to 300, "videoMb" to 600, "animatedOriginalMb" to 400, "videoThumbnailMb" to 64), normalized)
  }

  @Test fun finiteNumbersAreRoundedAndClamped() {
    val normalized = MediaCachePolicy.normalize(mapOf("imageMb" to -4, "videoMb" to 99999L, "animatedOriginalMb" to 200.5, "videoThumbnailMb" to 999))
    assertEquals(mapOf("imageMb" to 200, "videoMb" to 8192, "animatedOriginalMb" to 201, "videoThumbnailMb" to 64), normalized)
  }

  @Test fun corruptStoredTypesAndNonFiniteValuesUseDefaults() {
    for (value in listOf("500", Double.NaN, Double.POSITIVE_INFINITY, null)) {
      assertEquals(300, MediaCachePolicy.normalize(mapOf("imageMb" to value))["imageMb"])
    }
  }
}
