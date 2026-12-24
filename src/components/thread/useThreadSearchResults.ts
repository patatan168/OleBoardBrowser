/** スレッド内検索をフィルターと文字列照合に分け、入力中の再計算を抑える。 */
import { useMemo } from "react";
import { filterArrayPreservingIdentity } from "@/functions/common/filterArrayPreservingIdentity";
import type { typeParseDat } from "@/functions/dat/parseDat";
import { filterThreadResponses } from "@/functions/thread/threadSearchFilters";
import type { ThreadPresentationRuntimeDependencies } from "./threadScreenDependencies";

type SearchInput = Pick<
  ThreadPresentationRuntimeDependencies,
  "searchFilters" | "searchMatcher" | "searchTextCacheRef"
>;

/** NG適用済みレスから候補を選び、必要になった本文だけを検索用に変換する。 */
export function useThreadSearchResults(
  items: typeParseDat[],
  own: ReadonlySet<number>,
  replies: ReadonlySet<number>,
  { searchFilters, searchMatcher, searchTextCacheRef }: SearchInput,
) {
  const candidates = useMemo(
    () => filterThreadResponses(items, searchFilters, own, replies),
    [items, searchFilters, own, replies],
  );
  return useMemo(() => {
    if (!searchMatcher) {
      searchTextCacheRef.current = null;
      return candidates;
    }
    if (searchMatcher.kind === "direct") return filterArrayPreservingIdentity(candidates, searchMatcher.matches);
    const { regexMode, matches } = searchMatcher;
    if (searchTextCacheRef.current?.regexMode !== regexMode) {
      searchTextCacheRef.current = { regexMode, texts: new WeakMap() };
    }
    const { texts } = searchTextCacheRef.current;
    return filterArrayPreservingIdentity(candidates, (item) => matches(item, texts));
  }, [candidates, searchMatcher, searchTextCacheRef]);
}
