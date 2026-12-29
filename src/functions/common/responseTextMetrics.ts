const FULL_WIDTH_GLYPH_UNITS = 100;
const HALF_WIDTH_GLYPH_UNITS = 55;
const GLYPH_UNITS_CACHE_LIMIT = 4_096;
const glyphUnitsCache = new Map<number, number>();

/** native境界と永続キャッシュで共有する初期高さヒントの契約版。 */
export const INITIAL_LAYOUT_HINT_SCHEMA_VERSION = 1;

/** 本文1行、または明示改行ごとの推定文字幅。 */
export type ResponseBodyLayoutHint = number | readonly number[];

/** ヘッダー各欄を、表示時の文字サイズ別に合成できる固定順の推定文字幅。 */
export type ResponseHeaderLayoutHint = readonly [
  indexUnits: number,
  nameUnits: number,
  donguriUnits: number,
  wacchoiUnits: number,
  secondaryIdUnits: number,
  dateUnits: number,
  idUnits: number,
];

/** 初期ヘッダー高の固定幅ヒントへ変換する表示項目。 */
export type ResponseHeaderLayoutSource = Readonly<{
  index: number;
  name: string;
  donguri: string;
  wacchoi: string;
  secondaryId: string;
  date: string;
  id: string;
}>;

/** Unicode結合文字を含まない、頻出する全角文字範囲かを返す。 */
function isCommonFullWidthCodePoint(codePoint: number) {
  return (
    codePoint < 0x300 ||
    (codePoint >= 0x3041 && codePoint <= 0x3096) ||
    (codePoint >= 0x30a0 && codePoint <= 0x30ff) ||
    (codePoint >= 0x3400 && codePoint <= 0x4dbf) ||
    (codePoint >= 0x4e00 && codePoint <= 0x9fff) ||
    (codePoint >= 0xac00 && codePoint <= 0xd7af)
  );
}

/** 低頻度文字のUnicode幅判定を上限付きで再利用する。 */
function rememberGlyphUnits(codePoint: number, units: number) {
  if (glyphUnitsCache.size >= GLYPH_UNITS_CACHE_LIMIT) {
    const oldestCodePoint = glyphUnitsCache.keys().next().value;
    if (oldestCodePoint !== undefined) glyphUnitsCache.delete(oldestCodePoint);
  }
  glyphUnitsCache.set(codePoint, units);
  return units;
}

/** Unicodeコードポイントがレス本文で占める、おおよその整数幅を返す。 */
export function estimateResponseCodePointUnits(codePoint: number) {
  if (codePoint === 0x09) return HALF_WIDTH_GLYPH_UNITS * 4;
  if (codePoint <= 0x7f || (codePoint >= 0xff61 && codePoint <= 0xff9f)) return HALF_WIDTH_GLYPH_UNITS;
  if (isCommonFullWidthCodePoint(codePoint)) return FULL_WIDTH_GLYPH_UNITS;
  const cachedUnits = glyphUnitsCache.get(codePoint);
  if (cachedUnits !== undefined) return cachedUnits;
  return rememberGlyphUnits(codePoint, /\p{Mark}/u.test(String.fromCodePoint(codePoint)) ? 0 : FULL_WIDTH_GLYPH_UNITS);
}

/** 文字列全体を、レス高さ推定で使う整数幅へ変換する。 */
export function estimateResponseTextUnits(text: string) {
  let units = 0;
  for (let offset = 0; offset < text.length; ) {
    const codePoint = text.codePointAt(offset) ?? 0;
    units += estimateResponseCodePointUnits(codePoint);
    offset += codePoint > 0xffff ? 2 : 1;
  }
  return units;
}

/** DAT解析時に、初期ヘッダー高へ必要な静的文字幅を一度だけ集計する。 */
export function createResponseHeaderLayoutHint(source: ResponseHeaderLayoutSource): ResponseHeaderLayoutHint {
  return [
    estimateResponseTextUnits(String(source.index)),
    estimateResponseTextUnits(source.name || "名無しさん"),
    estimateResponseTextUnits(source.donguri),
    estimateResponseTextUnits(source.wacchoi),
    estimateResponseTextUnits(source.secondaryId),
    estimateResponseTextUnits(source.date),
    estimateResponseTextUnits(source.id),
  ];
}

/** 隣接レスの全欄が同じ幅なら、読み取り専用のヘッダー幅配列を共有する。 */
export function reuseResponseHeaderLayoutHint(
  hint: ResponseHeaderLayoutHint,
  previous?: ResponseHeaderLayoutHint,
): ResponseHeaderLayoutHint {
  if (!previous) return hint;
  for (let index = 0; index < hint.length; index++) {
    if (hint[index] !== previous[index]) return hint;
  }
  return previous;
}

/** 永続化・native境界から受け取ったヘッダー幅ヒントを検証する。 */
export function isResponseHeaderLayoutHint(value: unknown): value is ResponseHeaderLayoutHint {
  if (!Array.isArray(value) || value.length !== 7) return false;
  for (let index = 0; index < value.length; index++) {
    if (!Number.isSafeInteger(value[index]) || value[index] < 0) return false;
  }
  return true;
}

/** 本文幅pxを文字幅計算用の整数単位へ変換する。 */
export function getResponseLineCapacityUnits(contentWidth: number, fontSize: number) {
  return Math.max(1, (contentWidth / Math.max(1, fontSize)) * FULL_WIDTH_GLYPH_UNITS);
}
