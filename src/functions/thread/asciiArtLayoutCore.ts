/** URLと行末余白を除いたAAの文字幅を計測し、幅ごとの表示寸法を再利用する。 */
import { containsSchemeLessHttpUrl, matchHttpUrls } from "../url/httpUrl.ts";

/** AAの縮小前フォントサイズ。 */
export const ASCII_ART_BASE_FONT_SIZE = 16;
/** AAのフォントサイズに対する行高倍率。 */
export const ASCII_ART_LINE_HEIGHT_RATIO = 1.125;

const ASCII_ART_MIN_FONT_SIZE = 6;
const FALLBACK_HALF_WIDTH_RATIO = 0.55;
const FALLBACK_FULL_WIDTH_RATIO = 1;

type GetAdvanceRatio = (character: string) => number | undefined;

/** 同梱フォント未収録文字を端末フォントで描く場合の推定文字送り幅を返す。 */
function estimateFallbackAdvanceRatio(character: string) {
  if (/\p{Mark}/u.test(character)) return 0;
  const codePoint = character.codePointAt(0) ?? 0;
  return codePoint <= 0x7f || (codePoint >= 0xff61 && codePoint <= 0xff9f)
    ? FALLBACK_HALF_WIDTH_RATIO
    : FALLBACK_FULL_WIDTH_RATIO;
}

/** 行の配置を保つ空白・タブを含めて文字送り幅を合計し、長文では文字幅を再利用する。 */
function measureAsciiArtLine(
  line: string,
  getAdvanceRatio: GetAdvanceRatio,
  advances: Map<string, number> | undefined,
  spaceAdvanceRatio: number,
) {
  let width = 0;
  for (const character of line) {
    if (character === "\t") {
      width += spaceAdvanceRatio * 4;
      continue;
    }
    let advance = advances?.get(character);
    if (advance === undefined) {
      advance = getAdvanceRatio(character) ?? estimateFallbackAdvanceRatio(character);
      advances?.set(character, advance);
    }
    width += advance;
  }
  return width;
}

/** 折り返せるURLと行末余白を除き、AAの最長行のem単位の文字送り幅を返す。 */
export function measureLongestAsciiArtLine(body: string, getAdvanceRatio: GetAdvanceRatio) {
  let longestLine = 1;
  const fittingBody = body.includes("://") || containsSchemeLessHttpUrl(body) ? removeBodyUrls(body) : body;
  // 短いAAでは一時キャッシュを作る方が重いため、長文だけ文字幅を再利用する。
  const advances = body.length >= 256 ? new Map<string, number>() : undefined;
  const spaceAdvanceRatio = getAdvanceRatio(" ") ?? FALLBACK_HALF_WIDTH_RATIO;
  advances?.set(" ", spaceAdvanceRatio);
  let previousLine: string | undefined;
  for (let start = 0; start < fittingBody.length; ) {
    const newline = fittingBody.indexOf("\n", start);
    const end = newline < 0 ? fittingBody.length : newline;
    const line = fittingBody.slice(start, end).trimEnd();
    start = end + 1;
    // 縦長AAに多い同一行の連続は、最大幅が変わらないため再計算しない。
    if (line === previousLine) continue;
    previousLine = line;
    const width = measureAsciiArtLine(line, getAdvanceRatio, advances, spaceAdvanceRatio);
    longestLine = Math.max(longestLine, width);
  }
  return longestLine;
}

/** 折り返せるURLだけを除き、日本語・絵文字などの後続本文は幅計算へ残す。 */
function removeBodyUrls(body: string) {
  const parts: string[] = [];
  let offset = 0;
  for (const match of matchHttpUrls(body)) {
    parts.push(body.slice(offset, match.index));
    offset = match.index + match[0].length;
  }
  parts.push(body.slice(offset));
  return parts.join("");
}

/** 設定文字サイズを上限に横幅へ収める。androidPixelRatio指定時はAndroidのpx丸めも反映する。 */
export function calculateAsciiArtLayout(
  body: string,
  viewportWidth: number,
  getAdvanceRatio: GetAdvanceRatio,
  preferredFontSize = ASCII_ART_BASE_FONT_SIZE,
  androidPixelRatio = 0,
) {
  const lineWidth = measureLongestAsciiArtLine(body, getAdvanceRatio);
  return fitAsciiArtLayout(lineWidth, viewportWidth, preferredFontSize, androidPixelRatio);
}

/** React NativeのAndroid Textが使用するfloat変換と文字サイズのpx切り上げを再現する。 */
function getAndroidFontPixels(fontSize: number, pixelRatio: number) {
  return Math.ceil(Math.fround(Math.fround(fontSize) * Math.fround(pixelRatio)));
}

/** 端数のあるdpがAndroidで1px大きく描画されることを避け、収まる最大の文字サイズを返す。 */
function fitAndroidFontSize(lineWidth: number, viewportWidth: number, preferredFontSize: number, pixelRatio: number) {
  const availablePixels = Math.max(0, Math.floor(viewportWidth * pixelRatio) - 1);
  const fontPixels = Math.floor(availablePixels / lineWidth);
  if (fontPixels >= getAndroidFontPixels(preferredFontSize, pixelRatio)) return preferredFontSize;
  const fontSize = fontPixels / pixelRatio;
  // dp→float→pxの誤差だけを避ける微小値。見える大きさは同じ整数pxを維持する。
  return getAndroidFontPixels(fontSize, pixelRatio) > fontPixels ? (fontPixels - 0.0001) / pixelRatio : fontSize;
}

/** 計測済みの最長行を指定幅へ収め、文字幅の再走査を省く。 */
function fitAsciiArtLayout(
  lineWidth: number,
  viewportWidth: number,
  preferredFontSize: number,
  androidPixelRatio: number,
) {
  const fittedFontSize =
    androidPixelRatio > 0
      ? fitAndroidFontSize(lineWidth, viewportWidth, preferredFontSize, androidPixelRatio)
      : (viewportWidth - 1) / lineWidth;
  const fontSize = Math.min(preferredFontSize, Math.max(ASCII_ART_MIN_FONT_SIZE, fittedFontSize));
  return {
    fontSize,
    lineHeight: Math.ceil(fontSize * ASCII_ART_LINE_HEIGHT_RATIO),
  };
}

/**
 * AAの文字幅を再表示・画面幅変更で再利用し、保持文字数と件数を制限する。
 * @param getAdvanceRatio このキャッシュで固定して使うフォントの文字送り幅。
 * @param maximumCharacters 保持する本文の合計文字数。超過する単一本文は保持しない。
 * @param maximumEntries 保持する本文の最大件数。
 * @returns 幅ごとの表示寸法を返す処理と、再生成可能な参照の解放処理。
 */
export function createAsciiArtLayoutCache(
  getAdvanceRatio: GetAdvanceRatio,
  maximumCharacters = 262_144,
  maximumEntries = 128,
) {
  const widths = new Map<string, number>();
  let characters = 0;
  return {
    getLayout(
      body: string,
      viewportWidth: number,
      preferredFontSize = ASCII_ART_BASE_FONT_SIZE,
      androidPixelRatio = 0,
    ) {
      let width = widths.get(body);
      if (width !== undefined) {
        widths.delete(body);
        widths.set(body, width);
      } else {
        width = measureLongestAsciiArtLine(body, getAdvanceRatio);
        if (body.length <= maximumCharacters && maximumEntries > 0) {
          widths.set(body, width);
          characters += body.length;
          while (characters > maximumCharacters || widths.size > maximumEntries) {
            const oldest = widths.keys().next().value;
            if (oldest === undefined) break;
            widths.delete(oldest);
            characters -= oldest.length;
          }
        }
      }
      return fitAsciiArtLayout(width, viewportWidth, preferredFontSize, androidPixelRatio);
    },
    clear() {
      widths.clear();
      characters = 0;
    },
  };
}
