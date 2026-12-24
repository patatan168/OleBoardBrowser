/** 引用符と空白だけの通常検索は無効。正規表現では引用符も検索対象にする。 */
export function hasSearchQuery(query: string, regexMode: boolean) {
  return regexMode ? /\S/.test(query) : /[^\s"]/.test(query);
}

// 小文字化で生成・変更されない文字だけの検索語は、本文をそのまま照合できる。
const UNCASED_SEARCH_TERM = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー0-9 ]+$/u;

/** 小文字化を省いても部分一致の結果が変わらない語だけか確認する。 */
export function areSearchTermsUncased(terms: readonly string[]) {
  return terms.every((term) => UNCASED_SEARCH_TERM.test(term));
}

/**
 * 検索入力を比較用の小文字語へ変換する。二重引用符内は空白を含む一語として扱う。
 * @param query 利用者の検索入力。
 * @returns 空文字を除いた検索語。
 */
export function getSearchQueryTerms(query: string): string[] {
  const terms: string[] = [];
  let current = "";
  let quoted = false;

  const commit = () => {
    const term = current.trim().toLocaleLowerCase();
    if (term) terms.push(term);
    current = "";
  };

  for (let index = 0; index < query.length; index += 1) {
    const character = query[index];
    if (quoted && character === "\\" && query[index + 1] === '"') {
      current += '"';
      index += 1;
      continue;
    }
    if (character === '"') {
      if (quoted) commit();
      else if (current) commit();
      quoted = !quoted;
      continue;
    }
    if (!quoted && character === " ") {
      commit();
      continue;
    }
    current += character;
  }
  commit();
  return terms;
}

/**
 * 正規表現検索の入力を検証する。
 * @param query 利用者が入力した正規表現。
 * @returns 利用可能ならnull、不正な場合は画面表示用の短い理由。
 */
export function getSearchRegexError(query: string): string | null {
  if (!query.trim()) return null;
  try {
    new RegExp(query, "iu");
    return null;
  } catch (reason) {
    return reason instanceof SyntaxError ? "正規表現の形式が正しくありません" : "正規表現を利用できません";
  }
}

/** 小文字化済みの検索語と対象文字列を、指定されたAND/OR条件で照合する。 */
export function createSearchTermsMatcher(terms: readonly string[], orMode: boolean) {
  if (terms.length === 0) return () => true;
  if (terms.length === 1) {
    const term = terms[0];
    return (text: string) => text.includes(term);
  }
  return (normalizedText: string) => {
    for (const term of terms) {
      if (normalizedText.includes(term) === orMode) return orMode;
    }
    return !orMode;
  };
}

/**
 * 検索語の解析を一度だけ行い、複数候補へ再利用できる判定関数を作る。
 * @param query 利用者の検索入力。
 * @param orMode trueならOR、falseならAND条件として扱う。
 * @param regexMode trueなら入力全体を正規表現として扱う。
 * @returns 検索対象文字列を受け取る判定関数。不正な正規表現は常にfalseを返す。
 */
export function createSearchQueryMatcher(query: string, orMode: boolean, regexMode = false) {
  if (regexMode) {
    if (!query.trim()) return () => true;
    try {
      const expression = new RegExp(query, "iu");
      return (text: string) => expression.test(text);
    } catch {
      return () => false;
    }
  }
  const terms = getSearchQueryTerms(query);
  if (terms.length === 0) return () => true;
  const matches = createSearchTermsMatcher(terms, orMode);
  return (text: string) => matches(text.toLocaleLowerCase());
}

/**
 * 文字列が現在の検索モードで入力に一致するか判定する。
 * @param text 検索対象文字列。
 * @param query 利用者の検索入力。
 * @param orMode trueならOR、falseならAND条件として扱う。
 * @param regexMode trueなら入力全体を正規表現として扱う。
 * @returns 未入力または現在の検索条件に一致する場合はtrue。
 */
export function matchesSearchQuery(text: string, query: string, orMode: boolean, regexMode = false): boolean {
  return createSearchQueryMatcher(query, orMode, regexMode)(text);
}
