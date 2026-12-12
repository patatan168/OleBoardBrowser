package expo.modules.androidscrollplaceholder

import org.junit.Test

/** フォント計測へ進む前に、無効な寸法と過大な入力を拒否することを検証する。 */
class HomeRowMeasurementsTest {
  @Test(expected = IllegalArgumentException::class)
  fun invalidWidthDoesNotAccessAndroidResources() {
    HomeRowMeasurements.measure(null, listOf("title"), Double.NaN, 2.625, 1.0 / 2.625)
  }

  @Test(expected = IllegalArgumentException::class)
  fun oversizedRowSetDoesNotStartFontLayout() {
    HomeRowMeasurements.measure(null, List(10001) { "title" }, 371.0, 2.625, 1.0 / 2.625)
  }

  @Test(expected = IllegalArgumentException::class)
  fun oversizedTitleDoesNotStartFontLayout() {
    HomeRowMeasurements.measure(null, listOf("a".repeat(8193)), 371.0, 2.625, 1.0 / 2.625)
  }
}
