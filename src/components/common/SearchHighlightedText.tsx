/** 検索語に一致する文字断片を強調し、検索なしでは元の文字列を返す。 */
import { memo } from "react";
import { Platform, Text } from "react-native";
import { registerRuntimeMemoryCleanup } from "@/functions/common/runtimeMemoryCleanup";
import { getSearchQueryTerms } from "@/functions/common/searchQuery";
import { type BodyWordMarkers, mergeBodyWordMarkerParts } from "@/functions/thread/bodyWordMarkers";

type Props = {
  text: string;
  query: string;
  backgroundColor: string;
  orMode?: boolean;
  regexMode?: boolean;
  /** 検索位置を確定した後に、タイトルの改行制御を適用する。 */
  formatPart?: (text: string, start: number) => string;
  /** レス本文から指定された時だけ板別の常設マーカーを重ねる。 */
  markers?: BodyWordMarkers | null;
};

type TextPart = {
  text: string;
  highlighted: boolean;
  start: number;
};

const MAX_HIGHLIGHTS_PER_TEXT = Platform.OS === "android" ? 32 : 128;
const MAX_CACHED_TEXTS = Platform.OS === "android" ? 128 : 1_024;
const REGEXP_SPECIAL_CHARACTERS = /[.*+?^${}()|[\]\\]/g;
let cachedQuery: string | null = null;
let cachedOrMode = false;
let cachedRegexMode = false;
let cachedMatcher: RegExp | null = null;
const splitPartsCache = new Map<string, readonly TextPart[]>();

/** バックグラウンド移行時に、検索文字列と強調断片への参照を破棄する。 */
export function clearSearchHighlightedTextCache(): void {
  cachedQuery = null;
  cachedMatcher = null;
  splitPartsCache.clear();
}

registerRuntimeMemoryCleanup("search-highlighted-text", clearSearchHighlightedTextCache);

/** 同じ検索条件の解析と正規表現を共有し、セルごとの生成を避ける。 */
function getQueryMatcher(query: string, orMode: boolean, regexMode: boolean): RegExp | null {
  if (query === cachedQuery && orMode === cachedOrMode && regexMode === cachedRegexMode) return cachedMatcher;
  cachedQuery = query;
  cachedOrMode = orMode;
  cachedRegexMode = regexMode;
  cachedMatcher = null;
  splitPartsCache.clear();
  const terms = regexMode ? [query] : getSearchQueryTerms(query).sort((left, right) => right.length - left.length);
  if (terms.length === 0 || !terms[0]) return null;
  try {
    cachedMatcher = new RegExp(
      regexMode ? terms[0] : terms.map((term) => term.replace(REGEXP_SPECIAL_CHARACTERS, "\\$&")).join("|"),
      "giu",
    );
  } catch {
    return null;
  }
  return cachedMatcher;
}

/** 検索語を大文字・小文字を区別せず、元の文字位置を保った表示断片へ分割する。 */
function splitByQuery(text: string, query: string, orMode: boolean, regexMode: boolean): readonly TextPart[] {
  const matcher = getQueryMatcher(query, orMode, regexMode);
  if (!matcher) return [{ text, highlighted: false, start: 0 }];
  const cached = splitPartsCache.get(text);
  if (cached) return cached;

  const parts: TextPart[] = [];
  let cursor = 0;
  let highlightCount = 0;
  // 同期走査の開始時に必ず戻し、matchAllによる本文ごとの正規表現複製を避ける。
  matcher.lastIndex = 0;
  for (let match = matcher.exec(text); match && highlightCount < MAX_HIGHLIGHTS_PER_TEXT; match = matcher.exec(text)) {
    const matchIndex = match.index;
    if (match[0].length === 0) {
      // Unicode検索の空一致はサロゲートペアを分断せず、必ず次へ進める。
      matcher.lastIndex += (text.codePointAt(matcher.lastIndex) ?? 0) > 0xffff ? 2 : 1;
      continue;
    }
    if (matchIndex > cursor) parts.push({ text: text.slice(cursor, matchIndex), highlighted: false, start: cursor });
    const matchEnd = matchIndex + match[0].length;
    parts.push({ text: text.slice(matchIndex, matchEnd), highlighted: true, start: matchIndex });
    highlightCount += 1;
    cursor = matchEnd;
  }
  if (cursor < text.length) parts.push({ text: text.slice(cursor), highlighted: false, start: cursor });
  if (splitPartsCache.size >= MAX_CACHED_TEXTS) {
    const oldestText = splitPartsCache.keys().next().value;
    if (oldestText !== undefined) splitPartsCache.delete(oldestText);
  }
  splitPartsCache.set(text, parts);
  return parts;
}

/**
 * 文字列内で検索語に一致した箇所だけを、指定された背景色で表示する。
 * 親のTextから文字装飾と操作を継承できるよう、外側のTextは追加しない。
 */
export const SearchHighlightedText = memo(function SearchHighlightedText({
  text,
  query,
  backgroundColor,
  orMode = false,
  regexMode = false,
  formatPart,
  markers,
}: Props) {
  const searching = Boolean(query.trim());
  if (!searching && !markers) return text;
  const parts = searching ? splitByQuery(text, query, orMode, regexMode) : [{ text, start: 0, highlighted: false }];
  if (markers) {
    return mergeBodyWordMarkerParts(text, parts, markers.ranges(text)).map((part) =>
      part.kind === "plain" ? (
        part.text
      ) : (
        <Text
          key={`match-${part.start}`}
          style={{ backgroundColor: part.kind === "search" ? backgroundColor : markers.backgroundColor }}
        >
          {part.text}
        </Text>
      ),
    );
  }
  return parts.map((part) =>
    part.highlighted ? (
      <Text key={`match-${part.start}`} style={{ backgroundColor }}>
        {formatPart ? formatPart(part.text, part.start) : part.text}
      </Text>
    ) : formatPart ? (
      formatPart(part.text, part.start)
    ) : (
      part.text
    ),
  );
});

/** 検索なしの大量セルでは文字列を直接返し、不要な子コンポーネントを生成しない。 */
export function renderSearchHighlightedText(props: Props) {
  return props.query.trim() || props.markers?.ranges(props.text).length ? (
    <SearchHighlightedText {...props} />
  ) : (
    props.text
  );
}
