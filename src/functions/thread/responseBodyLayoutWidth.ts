/** AndroidのText計測と描画で、端数変換による1pxの幅差を作らないための幅変換。 */

/**
 * 実測幅を同じ物理pixel数でレイアウトできるdpへ変換する。
 * Androidのfloat変換で整数pxをわずかに超す場合だけ、同じpixelへ丸まる範囲で補正する。
 * @returns 有効な幅ならdp、未計測または不正な値なら0。
 */
export function getResponseBodyLayoutWidth(measuredWidth: number, pixelRatio: number): number {
  if (!Number.isFinite(measuredWidth) || measuredWidth <= 0 || !Number.isFinite(pixelRatio) || pixelRatio <= 0) {
    return 0;
  }
  const density = Math.fround(pixelRatio);
  const pixels = Math.round(measuredWidth * density);
  if (!Number.isFinite(pixels) || pixels <= 0) return 0;
  const width = pixels / density;
  const nativePixels = Math.fround(Math.fround(width) * density);
  // floatの数ULP以内だけを下げ、ceilが余分な1pxを加えるのを防ぐ。表示幅のpixel数は保つ。
  return nativePixels > pixels ? width * (1 - 2 ** -22) : width;
}
