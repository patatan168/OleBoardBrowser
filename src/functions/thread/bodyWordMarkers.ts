/** 本文ワードの一致区間を共有し、検索を優先したマーカー断片へ合成する。 */
export type WordMarkerRange = Readonly<{ start: number; end: number }>;
export type BodyWordMarkers = Readonly<{
  backgroundColor: string;
  ranges: (text: string) => readonly WordMarkerRange[];
  clear: () => void;
}>;
type SearchPart = Readonly<{ text: string; start: number; highlighted: boolean }>;
export type BodyMarkedPart = { text: string; start: number; kind: "plain" | "search" | "marker" };
const MAX_CACHED_TEXTS = 128;
const MAX_MARKER_RANGES = 128;

/**
 * 通常文字列のワードを一度だけコンパイルし、直近128本文の一致区間を再利用する。
 * @remarks 重なるワードは区間を統合し、描画用区間は1ブロック128区間までに抑える。
 * @param words 大文字小文字を区別せずに照合する通常文字列。
 * @param backgroundColor 現在のテーマで読みやすいマーカー色。
 */
export function createBodyWordMarkers(words: readonly string[], backgroundColor: string): BodyWordMarkers {
  const patterns = [...new Set(words.map((word) => word.trim()).filter(Boolean))]
    .sort((left, right) => right.length - left.length)
    .map((word) => word.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&"));
  const expression = patterns.length ? new RegExp(`(?:${patterns.join("|")})`, "giu") : null;
  const cache = new Map<string, readonly WordMarkerRange[]>();
  return {
    backgroundColor,
    clear: () => cache.clear(),
    ranges(text) {
      const cached = cache.get(text);
      if (cached) return cached;
      const ranges: { start: number; end: number }[] = [];
      if (expression && text) {
        expression.lastIndex = 0;
        for (let match = expression.exec(text); match; match = expression.exec(text)) {
          const start = match.index;
          const end = start + match[0].length;
          const previous = ranges.at(-1);
          if (previous && previous.end >= start) previous.end = Math.max(previous.end, end);
          else {
            if (ranges.length >= MAX_MARKER_RANGES) break;
            ranges.push({ start, end });
          }
          // 一致全体を消費して検索を速めても、再開は1コードポイント後として重なりを拾う。
          expression.lastIndex = start + ((text.codePointAt(start) ?? 0) > 0xffff ? 2 : 1);
        }
      }
      if (cache.size >= MAX_CACHED_TEXTS) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined) cache.delete(oldest);
      }
      cache.set(text, ranges);
      return ranges;
    },
  };
}

/** 検索の一致範囲を優先し、その外側だけへ板別マーカーを重ねる。元の文字と位置は保持する。 */
export function mergeBodyWordMarkerParts(
  text: string,
  searchParts: readonly SearchPart[],
  ranges: readonly WordMarkerRange[],
): BodyMarkedPart[] {
  const result: BodyMarkedPart[] = [];
  let rangeIndex = 0;
  for (const part of searchParts) {
    let start = part.start;
    const partEnd = start + part.text.length;
    while (start < partEnd) {
      while (ranges[rangeIndex] && ranges[rangeIndex].end <= start) rangeIndex++;
      const range = ranges[rangeIndex];
      const marked = range !== undefined && range.start <= start;
      const end = Math.min(partEnd, range ? (marked ? range.end : range.start) : partEnd);
      result.push({
        text: text.slice(start, end),
        start,
        kind: part.highlighted ? "search" : marked ? "marker" : "plain",
      });
      start = end;
    }
  }
  return result;
}
