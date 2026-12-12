/** AAの幅を再利用し、設定文字サイズとAndroidの描画単位に合う表示寸法を提供する。 */
import { PixelRatio, Platform } from "react-native";
import { registerRuntimeMemoryCleanup } from "../common/runtimeMemoryCleanup";
import { ASCII_ART_BASE_FONT_SIZE, ASCII_ART_LINE_HEIGHT_RATIO, createAsciiArtLayoutCache } from "./asciiArtLayoutCore";
import { getTextarAdvanceRatio } from "./textarAdvance";

export { ASCII_ART_BASE_FONT_SIZE, ASCII_ART_LINE_HEIGHT_RATIO };

const layoutCache = createAsciiArtLayoutCache(getTextarAdvanceRatio);
registerRuntimeMemoryCleanup("ascii-art-layout", () => layoutCache.clear());

/** Textarの文字送り幅を使い、設定文字サイズを上限に実描画のpxへ収める。 */
export function getAsciiArtLayout(
  body: string,
  viewportWidth: number,
  preferredFontSize = ASCII_ART_BASE_FONT_SIZE,
  density = Platform.OS === "android" ? PixelRatio.get() : 0,
) {
  const fittingWidth = density > 0 ? Math.round(viewportWidth * density) / density : viewportWidth;
  return layoutCache.getLayout(body, fittingWidth, preferredFontSize, density);
}
