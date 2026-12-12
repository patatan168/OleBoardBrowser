export type FavoriteResponseSearch = {
  query: string;
  orMode: boolean;
  regexMode: boolean;
};

/** 検索条件を比較・React keyへ利用できる安定した文字列に変換する。 */
export function getFavoriteResponseSearchKey(search: FavoriteResponseSearch): string {
  return `${search.regexMode ? "regex" : search.orMode ? "or" : "and"}\u0000${search.query.trim()}`;
}

/**
 * UI上の検索条件から保存可能なお気に入りを作る。
 * @param query 検索入力。
 * @param orMode 通常検索時のOR指定。
 * @param regexMode 正規表現検索の指定。
 * @returns 空白を除去し、正規表現ではOR指定を無効化した検索条件。
 */
export function createFavoriteResponseSearch(
  query: string,
  orMode: boolean,
  regexMode: boolean,
): FavoriteResponseSearch {
  return {
    query: query.trim(),
    orMode: regexMode ? false : orMode,
    regexMode,
  };
}

function normalizeFavoriteResponseSearch(value: unknown): FavoriteResponseSearch | null {
  if (typeof value === "string") {
    const query = value.trim();
    return query ? createFavoriteResponseSearch(query, false, false) : null;
  }
  if (!value || typeof value !== "object") return null;
  const search = value as Partial<FavoriteResponseSearch>;
  if (typeof search.query !== "string" || !search.query.trim()) return null;
  return createFavoriteResponseSearch(search.query, search.orMode === true, search.regexMode === true);
}

/**
 * 旧形式の文字列配列を含む保存値を、重複のない検索条件へ変換する。
 * @param value 保存データ由来の不明な値。
 * @returns 最初に現れた順序を維持した検索条件。
 */
export function normalizeFavoriteResponseSearches(value: unknown): FavoriteResponseSearch[] {
  if (!Array.isArray(value)) return [];
  const result: FavoriteResponseSearch[] = [];
  const keys = new Set<string>();
  for (const item of value) {
    const search = normalizeFavoriteResponseSearch(item);
    if (!search) continue;
    const key = getFavoriteResponseSearchKey(search);
    if (keys.has(key)) continue;
    keys.add(key);
    result.push(search);
  }
  return result;
}

/** 検索条件を設定画面で判別できる短い表示名へ変換する。 */
export function formatFavoriteResponseSearch(search: FavoriteResponseSearch): string {
  if (search.regexMode) return `正規表現 · ${search.query}`;
  if (search.orMode) return `OR · ${search.query}`;
  return search.query;
}
