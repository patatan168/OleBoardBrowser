/** 検索対象のレス列が変わる時だけ本文索引を更新し、検索語ごとの全件再構築を避ける。 */
import { type RefObject, useMemo } from "react";
import type { typeParseDat } from "@/functions/dat/parseDat";
import type { SearchTextCache } from "./responseContentTypes";

const EMPTY_SEARCH_TEXTS: ReadonlyMap<string, string> = new Map();

/**
 * 通常検索は小文字化した索引を共有し、正規表現検索は元の文字列を使う。
 * @param items NG表示を反映した、不変のレス列。
 * @param active 検索語がある場合だけtrue。
 * @param regexMode 正規表現検索の場合はtrue。切り替え時に索引を作り直す。
 * @param cache 画面が所有するレスハッシュ別の検索文字列キャッシュ。
 * @returns 名前・識別子・本文を含む検索文字列。
 */
export function useResponseSearchTexts(
  items: readonly typeParseDat[],
  active: boolean,
  regexMode: boolean,
  cache: RefObject<SearchTextCache | null>,
): ReadonlyMap<string, string> {
  return useMemo(() => {
    if (!active) {
      cache.current = null;
      return EMPTY_SEARCH_TEXTS;
    }
    const previous = cache.current?.regexMode === regexMode ? cache.current.texts : undefined;
    const next = new Map<string, string>();
    for (const item of items) {
      const cached = previous?.get(item.hash);
      if (cached !== undefined) {
        next.set(item.hash, cached);
        continue;
      }
      const text = `${item.name}\n${item.donguri}\n${item.wacchoi}\n${item.id}\n${item.secondaryId}\n${item.body}`;
      next.set(item.hash, regexMode ? text : text.toLocaleLowerCase());
    }
    cache.current = { regexMode, texts: next };
    return next;
  }, [items, active, regexMode, cache]);
}
