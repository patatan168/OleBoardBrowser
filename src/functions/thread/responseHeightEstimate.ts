import {
  createResponseHeaderLayoutHint,
  estimateResponseCodePointUnits,
  estimateResponseTextUnits,
  getResponseLineCapacityUnits,
  type ResponseBodyLayoutHint,
  type ResponseHeaderLayoutHint,
  type ResponseHeaderLayoutSource,
} from "../common/responseTextMetrics.ts";
import { estimateResponseHeaderBlockLines, getResponseHeaderBlockGap } from "./responseHeaderFlow.ts";

const DEFAULT_RESPONSE_BODY_FONT_SIZE = 15;
const DEFAULT_RESPONSE_BODY_LINE_HEIGHT = 23;
const DEFAULT_RESPONSE_BODY_TOP_MARGIN = 4;
const DEFAULT_RESPONSE_VERTICAL_PADDING = 10;
const DEFAULT_RESPONSE_HEADER_FONT_SIZE = 12;
const DEFAULT_RESPONSE_HEADER_LINE_HEIGHT = 20;
const RESPONSE_SINGLE_LINE_CHROME_HEIGHT = 45;
/** 既存の実測由来の文字幅補正を、ブロック単位の幅にも引き継ぐ。 */
const HEADER_LAYOUT_WIDTH_CALIBRATION = 1.09;
const HEADER_ID_PREFIX_UNITS = estimateResponseTextUnits("ID:");
const HEADER_WACCHOI_DECORATION_UNITS = estimateResponseTextUnits("() ");
const HEADER_ASCII_CHARACTER_UNITS = estimateResponseTextUnits("0");

export type ResponseHeaderOccurrenceEstimate = {
  ordinal: number;
  total: number;
};

export type ResponseHeaderEstimate = ResponseHeaderLayoutSource & {
  referenceCount: number;
  treeParent: number | null;
  headerLayoutHint?: ResponseHeaderLayoutHint;
  /** 表示名の上書き。空文字は名前欄を省略し、undefinedはDATの名前を使う。 */
  displayName?: string;
  idOccurrence?: ResponseHeaderOccurrenceEstimate;
  secondaryIdOccurrence?: ResponseHeaderOccurrenceEstimate;
  wacchoiOccurrence?: ResponseHeaderOccurrenceEstimate;
};

/** 指定フォントサイズの文字列が占める、おおよその横幅を返す。 */
function estimateTextWidth(text: string, fontSize: number) {
  return estimateTextWidthFromUnits(estimateResponseTextUnits(text), fontSize);
}

/** 集計済み文字幅を指定フォントサイズのpxへ戻す。 */
function estimateTextWidthFromUnits(units: number, fontSize: number) {
  return ((units / 100) * fontSize) / HEADER_LAYOUT_WIDTH_CALIBRATION;
}

/** 数字と半角記号で構成する出現回数表示の幅を、文字列の連結なしで求める。 */
function estimateOccurrenceUnits(occurrence: ResponseHeaderOccurrenceEstimate, leadingSpace: boolean) {
  const length = String(occurrence.ordinal).length + 1 + String(occurrence.total).length;
  return (length + (leadingSpace ? 1 : 0)) * HEADER_ASCII_CHARACTER_UNITS;
}

/** 実際の描画と同じブロック順・間隔で、静的文字幅と返信数・出現順を行へ詰める。 */
function estimateResponseHeaderLineCountFromResolvedHint(
  header: ResponseHeaderLayoutSource,
  hint: ResponseHeaderLayoutHint,
  referenceCount: number,
  treeParent: number | null,
  contentWidth: number,
  fontSize: number,
  idOccurrence?: ResponseHeaderOccurrenceEstimate,
  secondaryIdOccurrence?: ResponseHeaderOccurrenceEstimate,
  wacchoiOccurrence?: ResponseHeaderOccurrenceEstimate,
  displayName?: string,
) {
  const metaFontSize = Math.max(8, fontSize - 1);
  const referenceUnits = referenceCount > 0 ? (String(referenceCount).length + 2) * HEADER_ASCII_CHARACTER_UNITS : 0;
  const numberWidth = estimateTextWidthFromUnits(hint[0] + referenceUnits, fontSize);
  const nameUnits = displayName === undefined ? hint[1] : estimateResponseTextUnits(displayName);
  const nameWidth = nameUnits > 0 ? estimateTextWidthFromUnits(nameUnits, fontSize + 2) : 0;
  const dateWidth = header.date ? estimateTextWidthFromUnits(hint[5], metaFontSize) : 0;
  const idWidth = header.id
    ? estimateTextWidthFromUnits(
        HEADER_ID_PREFIX_UNITS + hint[6] + (idOccurrence ? estimateOccurrenceUnits(idOccurrence, true) : 0),
        metaFontSize,
      )
    : 0;
  const gap = getResponseHeaderBlockGap(fontSize);
  // 通常の4欄が確実に1行へ入るときは、配列を作らずに行数を確定する。
  if (
    !header.donguri &&
    !header.wacchoi &&
    !header.secondaryId &&
    treeParent === null &&
    numberWidth >= 0 &&
    nameWidth >= 0 &&
    dateWidth >= 0 &&
    idWidth >= 0 &&
    gap >= 0 &&
    numberWidth + nameWidth + dateWidth + idWidth + gap * 3 < contentWidth - 0.000001
  ) {
    return 1;
  }
  const widths = [numberWidth];
  if (treeParent !== null) widths.push(estimateTextWidth(`↳ ${treeParent}`, fontSize));
  if (nameUnits > 0) widths.push(nameWidth);
  if (header.donguri) widths.push(8 + estimateTextWidthFromUnits(hint[2], metaFontSize));
  if (header.wacchoi) {
    widths.push(
      estimateTextWidthFromUnits(
        HEADER_WACCHOI_DECORATION_UNITS +
          hint[3] +
          (wacchoiOccurrence ? estimateOccurrenceUnits(wacchoiOccurrence, false) : 3 * HEADER_ASCII_CHARACTER_UNITS),
        fontSize,
      ),
    );
  }
  if (header.secondaryId) {
    widths.push(
      estimateTextWidthFromUnits(
        HEADER_ID_PREFIX_UNITS +
          hint[4] +
          (secondaryIdOccurrence ? estimateOccurrenceUnits(secondaryIdOccurrence, true) : 0),
        metaFontSize,
      ),
    );
  }
  if (header.date) widths.push(dateWidth);
  if (header.id) widths.push(idWidth);

  return estimateResponseHeaderBlockLines(widths, contentWidth, gap, true);
}

/**
 * DAT解析済みの静的文字幅から、本文を走査せずヘッダーの折り返し行数を概算する。
 * @param header 実際にヘッダーへ描画する値。
 * @param hint DAT解析時に集計した各欄の文字幅。
 * @param contentWidth ヘッダーTextが利用できる横幅。
 * @param fontSize ヘッダーの基準文字サイズ。
 * @returns 1以上の推定表示行数。
 */
export function estimateResponseHeaderLineCountFromHint(
  header: ResponseHeaderEstimate,
  hint: ResponseHeaderLayoutHint,
  contentWidth: number,
  fontSize = DEFAULT_RESPONSE_HEADER_FONT_SIZE,
) {
  return estimateResponseHeaderLineCountFromResolvedHint(
    header,
    hint,
    header.referenceCount,
    header.treeParent,
    contentWidth,
    fontSize,
    header.idOccurrence,
    header.secondaryIdOccurrence,
    header.wacchoiOccurrence,
    header.displayName,
  );
}

/**
 * 未計測レスのヘッダーについて、名前・日時・ID等を含む折り返し行数を概算する。
 *
 * @param header 実際にヘッダーへ描画する値。
 * @param contentWidth ヘッダーTextが利用できる横幅。
 * @param fontSize ヘッダーの基準文字サイズ。
 * @returns 1以上の推定表示行数。
 */
export function estimateResponseHeaderLineCount(
  header: ResponseHeaderEstimate,
  contentWidth: number,
  fontSize = DEFAULT_RESPONSE_HEADER_FONT_SIZE,
) {
  if (header.headerLayoutHint) {
    return estimateResponseHeaderLineCountFromHint(header, header.headerLayoutHint, contentWidth, fontSize);
  }
  return estimateResponseHeaderLineCountFromHint(
    header,
    createResponseHeaderLayoutHint(header),
    contentWidth,
    fontSize,
  );
}

/**
 * 初期一覧向けに、解析済み幅と後段で決まる返信数・ツリー親だけから外枠高を算出する。
 * @param header DAT由来の静的ヘッダー値。
 * @param hint DAT解析時に集計した各欄の文字幅。
 * @param referenceCount このレスが参照された件数。
 * @param treeParent ツリー表示時の親レス番号。
 * @param contentWidth ヘッダーTextが利用できる横幅。
 * @param verticalPadding レス内の上下余白。
 * @param fontSize ヘッダーの基準文字サイズ。
 * @param lineHeight ヘッダーの行高。
 * @param idOccurrence 通常IDの出現順表示。
 * @param secondaryIdOccurrence 第2IDの出現順表示。
 * @param wacchoiOccurrence ワッチョイの出現順表示。
 * @param displayName 表示する名前。空文字で省略し、undefinedなら解析時の幅を使う。
 * @returns 本文・メディアを除いた推定高。
 */
export function estimateInitialResponseChromeHeightFromHint(
  header: ResponseHeaderLayoutSource,
  hint: ResponseHeaderLayoutHint,
  referenceCount: number,
  treeParent: number | null,
  contentWidth: number,
  verticalPadding = DEFAULT_RESPONSE_VERTICAL_PADDING,
  fontSize = DEFAULT_RESPONSE_HEADER_FONT_SIZE,
  lineHeight = DEFAULT_RESPONSE_HEADER_LINE_HEIGHT,
  idOccurrence?: ResponseHeaderOccurrenceEstimate,
  secondaryIdOccurrence?: ResponseHeaderOccurrenceEstimate,
  wacchoiOccurrence?: ResponseHeaderOccurrenceEstimate,
  displayName?: string,
) {
  const lineCount = estimateResponseHeaderLineCountFromResolvedHint(
    header,
    hint,
    referenceCount,
    treeParent,
    contentWidth,
    fontSize,
    idOccurrence,
    secondaryIdOccurrence,
    wacchoiOccurrence,
    displayName,
  );
  return (
    RESPONSE_SINGLE_LINE_CHROME_HEIGHT +
    (verticalPadding - DEFAULT_RESPONSE_VERTICAL_PADDING) * 2 +
    (lineHeight - DEFAULT_RESPONSE_HEADER_LINE_HEIGHT) +
    (lineCount - 1) * lineHeight
  );
}

/**
 * ヘッダーの折り返しを含むレス外枠の固定高を概算する。
 *
 * @param header 実際にヘッダーへ描画する値。
 * @param contentWidth ヘッダーTextが利用できる横幅。
 * @param verticalPadding レス内の上下余白。
 * @param fontSize ヘッダーの基準文字サイズ。
 * @param lineHeight ヘッダーの行高。
 * @returns 本文・メディアを除いた推定高。
 */
export function estimateResponseChromeHeight(
  header: ResponseHeaderEstimate,
  contentWidth: number,
  verticalPadding = DEFAULT_RESPONSE_VERTICAL_PADDING,
  fontSize = DEFAULT_RESPONSE_HEADER_FONT_SIZE,
  lineHeight = DEFAULT_RESPONSE_HEADER_LINE_HEIGHT,
) {
  const lineCount = estimateResponseHeaderLineCount(header, contentWidth, fontSize);
  return (
    RESPONSE_SINGLE_LINE_CHROME_HEIGHT +
    (verticalPadding - DEFAULT_RESPONSE_VERTICAL_PADDING) * 2 +
    (lineHeight - DEFAULT_RESPONSE_HEADER_LINE_HEIGHT) +
    (lineCount - 1) * lineHeight
  );
}

/**
 * 未計測のレス本文について、明示改行と画面幅による折り返しを含む表示行数を概算する。
 *
 * @param body 表示用に整形済みのレス本文。
 * @param contentWidth 本文Textが利用できる横幅。
 * @param asciiArt 横幅へ縮小するAA表示かどうか。
 * @param fontSize 通常本文の文字サイズ。
 * @returns 1以上の推定表示行数。
 */
export function estimateResponseBodyLineCount(
  body: string,
  contentWidth: number,
  asciiArt: boolean,
  fontSize = DEFAULT_RESPONSE_BODY_FONT_SIZE,
) {
  if (asciiArt) {
    let lineCount = 1;
    for (let offset = 0; offset < body.length; offset += 1) {
      if (body.charCodeAt(offset) === 10) lineCount += 1;
    }
    return lineCount;
  }

  const lineCapacity = getResponseLineCapacityUnits(contentWidth, fontSize);
  let lineCount = 0;
  let lineWidth = 0;
  for (let offset = 0; offset < body.length; ) {
    const codePoint = body.codePointAt(offset) ?? 0;
    offset += codePoint > 0xffff ? 2 : 1;
    if (codePoint === 0x0a) {
      lineCount += Math.max(1, Math.ceil(lineWidth / lineCapacity));
      lineWidth = 0;
      continue;
    }
    lineWidth += estimateResponseCodePointUnits(codePoint);
  }
  return Math.max(1, lineCount + Math.max(1, Math.ceil(lineWidth / lineCapacity)));
}

/**
 * ハッシュ走査時の行幅集計から、本文を再走査せず表示行数を概算する。
 * @param hint 明示改行がなければ単一行幅、あれば行ごとの幅。
 * @param contentWidth 本文Textが利用できる横幅。
 * @param fontSize 通常本文の文字サイズ。
 * @returns 1以上の推定表示行数。
 */
export function estimateResponseBodyLineCountFromHint(
  hint: ResponseBodyLayoutHint,
  contentWidth: number,
  fontSize = DEFAULT_RESPONSE_BODY_FONT_SIZE,
) {
  const lineCapacity = getResponseLineCapacityUnits(contentWidth, fontSize);
  if (typeof hint === "number") return Math.max(1, Math.ceil(hint / lineCapacity));
  let lineCount = 0;
  for (const lineWidthUnits of hint) lineCount += Math.max(1, Math.ceil(lineWidthUnits / lineCapacity));
  return Math.max(1, lineCount);
}

/**
 * 本文の折り返し行数と表示モード固有の行高から、未実測の本文高を概算する。
 * @param body 表示用に整形済みのレス本文。
 * @param contentWidth 本文Textが利用できる横幅。
 * @param asciiArt AA表示かどうか。
 * @param asciiArtLineHeight AAのTextar文字幅から決まった実表示行高。
 * @param fontSize 通常本文の文字サイズ。
 * @param lineHeight 通常本文の行高。
 * @param topMargin ヘッダーと本文の間隔。
 * @returns 本文上余白を含む推定高。
 */
export function estimateResponseBodyHeight(
  body: string,
  contentWidth: number,
  asciiArt: boolean,
  asciiArtLineHeight = DEFAULT_RESPONSE_BODY_LINE_HEIGHT,
  fontSize = DEFAULT_RESPONSE_BODY_FONT_SIZE,
  lineHeight = DEFAULT_RESPONSE_BODY_LINE_HEIGHT,
  topMargin = DEFAULT_RESPONSE_BODY_TOP_MARGIN,
) {
  const lineCount = estimateResponseBodyLineCount(body, contentWidth, asciiArt, fontSize);
  const resolvedLineHeight = asciiArt ? Math.max(1, asciiArtLineHeight) : Math.max(1, lineHeight);
  return Math.max(0, topMargin) + lineCount * resolvedLineHeight;
}

/**
 * 全レスの初期モデル用に、半角・全角の表示幅を反映してヘッダー高を概算する。
 * 日時やIDを全角相当で数えると1行分の過大補正が連続するため、実表示と同じ幅推定を共有する。
 *
 * @param header 実際にヘッダーへ描画する値。
 * @param contentWidth ヘッダーTextが利用できる横幅。
 * @param verticalPadding レス内の上下余白。
 * @param fontSize ヘッダーの基準文字サイズ。
 * @param lineHeight ヘッダーの行高。
 * @returns 本文・メディアを除いた軽量推定高。
 */
export function estimateInitialResponseChromeHeight(
  header: ResponseHeaderEstimate,
  contentWidth: number,
  verticalPadding = DEFAULT_RESPONSE_VERTICAL_PADDING,
  fontSize = DEFAULT_RESPONSE_HEADER_FONT_SIZE,
  lineHeight = DEFAULT_RESPONSE_HEADER_LINE_HEIGHT,
) {
  return estimateResponseChromeHeight(header, contentWidth, verticalPadding, fontSize, lineHeight);
}

/**
 * 全レスの初期モデル用に、半角・全角の表示幅を反映して本文高を概算する。
 * URLを全角相当で数えるとメディア行の予約高と重複して過大補正になるため、実表示と同じ幅推定を共有する。
 *
 * @param body 未整形のレス本文。
 * @param contentWidth 本文Textが利用できる横幅。
 * @param fontSize 通常本文の文字サイズ。
 * @param lineHeight 通常本文の行高。
 * @param topMargin ヘッダーと本文の間隔。
 * @param layoutHint ハッシュ生成時に集計済みなら本文の再走査を避ける行幅情報。
 * @returns 本文上余白を含む軽量推定高。
 */
export function estimateInitialResponseBodyHeight(
  body: string,
  contentWidth: number,
  fontSize = DEFAULT_RESPONSE_BODY_FONT_SIZE,
  lineHeight = DEFAULT_RESPONSE_BODY_LINE_HEIGHT,
  topMargin = DEFAULT_RESPONSE_BODY_TOP_MARGIN,
  layoutHint?: ResponseBodyLayoutHint,
) {
  const lineCount =
    layoutHint === undefined
      ? estimateResponseBodyLineCount(body, contentWidth, false, fontSize)
      : estimateResponseBodyLineCountFromHint(layoutHint, contentWidth, fontSize);
  return Math.max(0, topMargin) + lineCount * Math.max(1, lineHeight);
}
