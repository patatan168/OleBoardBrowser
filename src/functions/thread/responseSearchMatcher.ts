/** スレッド内と板内の全項目検索で使う、レス各欄の直接照合。 */
import {
  areSearchTermsUncased,
  createSearchQueryMatcher,
  createSearchTermsMatcher,
  getSearchQueryTerms,
} from "@/functions/common/searchQuery";
import type { DatResponseSearchFields } from "@/functions/dat/parseDat";

/** 大小文字を持たない語には欄の区切りの改行や板内検索の「ID:」も含まれない。 */
function containsTerm(item: DatResponseSearchFields, term: string) {
  return (
    item.body.includes(term) ||
    item.name.includes(term) ||
    item.donguri.includes(term) ||
    item.id.includes(term) ||
    item.secondaryId.includes(term) ||
    item.wacchoi.includes(term)
  );
}

/** 小文字化や各欄の連結を省ける場合だけ、元のレスを直接判定する関数を返す。 */
export function createUncasedResponseMatcher(terms: readonly string[], orMode: boolean) {
  if (!terms.length || !areSearchTermsUncased(terms)) return null;
  if (terms.length === 1) return (item: DatResponseSearchFields) => containsTerm(item, terms[0]);
  return (item: DatResponseSearchFields) => {
    for (const term of terms) if (containsTerm(item, term) === orMode) return orMode;
    return !orMode;
  };
}

/** 検索を解除したときとメモリ警告時に、連結済みのレス本文をまとめて解放する。 */
export type SearchTextCache = {
  regexMode: boolean;
  texts: WeakMap<DatResponseSearchFields, string>;
};

/** 入力ごとに照合方法を一つだけ選ぶ。正規表現は前後の空白も含む元の入力を使う。 */
function createThreadResponseMatcher(terms: readonly string[], orMode: boolean, regexMode: boolean) {
  if (!terms.length) return null;
  const direct = regexMode ? null : createUncasedResponseMatcher(terms, orMode);
  if (direct) return { kind: "direct" as const, matches: direct };

  const matches = regexMode
    ? createSearchQueryMatcher(terms[0], orMode, true)
    : createSearchTermsMatcher(terms, orMode);
  return {
    kind: "text" as const,
    regexMode,
    matches(item: DatResponseSearchFields, texts: SearchTextCache["texts"]) {
      let text = texts.get(item);
      if (text === undefined) {
        const original = `${item.name}\n${item.donguri}\n${item.wacchoi}\n${item.id}\n${item.secondaryId}\n${item.body}`;
        text = regexMode ? original : original.toLocaleLowerCase();
        texts.set(item, text);
      }
      return matches(text);
    },
  };
}

/** 強調表示・結果位置の識別・レス照合で同じ入力の解析結果を共有する。 */
export function prepareThreadResponseSearch(query: string, orMode: boolean, regexMode: boolean) {
  const trimmed = query.trim();
  // 正規表現の前後の空白も照合条件。空白だけの入力は検索解除として扱う。
  const normalizedSearchQuery = regexMode && trimmed ? query : trimmed.toLocaleLowerCase();
  const searchTerms = regexMode ? (trimmed ? [query] : []) : getSearchQueryTerms(query);
  const searchMatcher = createThreadResponseMatcher(searchTerms, orMode, regexMode);
  return { normalizedSearchQuery, searchTerms, searchMatcher };
}
