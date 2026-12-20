/** 検索条件・検索復帰の状態と参照を画面インスタンス内で所有する。 */

import { useMemo, useRef, useState } from "react";
import type { TextInput } from "react-native";
import {
  createSearchQueryMatcher,
  createSearchTermsMatcher,
  getSearchQueryTerms,
  getSearchRegexError,
} from "@/functions/common/searchQuery";
import type { ThreadScreenProps } from "./ThreadScreen.types";
import type { StoredSearchReturnPosition } from "./threadReadRestore";
import { useRenderedSearchQuery } from "./useRenderedSearchQuery";

/** 検索条件・検索復帰の状態と参照を初期化し、再描画間で同じrefを保持する。 */
export function useThreadSearchState({
  initialHighlightQuery,
  initialHighlightOrMode,
  initialHighlightRegexMode,
}: Pick<ThreadScreenProps, "initialHighlightQuery" | "initialHighlightOrMode" | "initialHighlightRegexMode">) {
  const [query, setQuery] = useState("");
  const [searchRestoreViewportReady, setSearchRestoreViewportReady] = useState(true);
  const [searchAnchorRequestId, setSearchAnchorRequestId] = useState<number | null>(null);
  const [searchOrMode, setSearchOrMode] = useState(initialHighlightOrMode ?? false);
  const [searchRegexMode, setSearchRegexMode] = useState(initialHighlightRegexMode ?? false);
  const rawSearchActive = useMemo(
    () => (searchRegexMode ? query.trim().length > 0 : getSearchQueryTerms(query).length > 0),
    [query, searchRegexMode],
  );
  const renderedSearchQuery = useRenderedSearchQuery(query);
  const normalizedSearchQuery = useMemo(
    () => (searchRegexMode ? renderedSearchQuery.trim() : renderedSearchQuery.trim().toLocaleLowerCase()),
    [renderedSearchQuery, searchRegexMode],
  );
  const searchTerms = useMemo(
    () =>
      searchRegexMode
        ? normalizedSearchQuery
          ? [normalizedSearchQuery]
          : []
        : getSearchQueryTerms(renderedSearchQuery),
    [normalizedSearchQuery, renderedSearchQuery, searchRegexMode],
  );
  const searchMatcher = useMemo(
    () =>
      searchRegexMode
        ? createSearchQueryMatcher(renderedSearchQuery, searchOrMode, true)
        : createSearchTermsMatcher(searchTerms, searchOrMode),
    [renderedSearchQuery, searchOrMode, searchRegexMode, searchTerms],
  );
  const searchRegexError = searchRegexMode ? getSearchRegexError(query) : null;
  const activeSearchHighlightQuery = normalizedSearchQuery || initialHighlightQuery?.trim() || "";
  const activeSearchRegexMode = normalizedSearchQuery ? searchRegexMode : (initialHighlightRegexMode ?? false);
  const [searchVisible, setSearchVisible] = useState(false);
  const searchInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const searchOpenedRef = useRef(false);
  const searchReturnPositionRef = useRef<StoredSearchReturnPosition | null>(null);
  const searchRestorePendingRef = useRef(false);
  const searchAnchorRequestIdRef = useRef<number | null>(null);
  const searchAnchorRequestSequenceRef = useRef(0);
  const searchAnchorMinimumViewportRevisionRef = useRef(0);
  const searchRestoreCompletionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchRestoreKeyboardTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchResultStartPendingRef = useRef(false);
  const positionedSearchResultIdentityRef = useRef<string | null>(null);
  const renderedSearchActiveRef = useRef(searchTerms.length > 0);
  const rawSearchActiveRef = useRef(rawSearchActive);
  rawSearchActiveRef.current = rawSearchActive;
  renderedSearchActiveRef.current = searchTerms.length > 0;
  return {
    query,
    setQuery,
    searchRestoreViewportReady,
    setSearchRestoreViewportReady,
    searchAnchorRequestId,
    setSearchAnchorRequestId,
    searchOrMode,
    setSearchOrMode,
    searchRegexMode,
    setSearchRegexMode,
    rawSearchActive,
    renderedSearchQuery,
    normalizedSearchQuery,
    searchTerms,
    searchMatcher,
    searchRegexError,
    activeSearchHighlightQuery,
    activeSearchRegexMode,
    searchVisible,
    setSearchVisible,
    searchInputRef,
    searchOpenedRef,
    searchReturnPositionRef,
    searchRestorePendingRef,
    searchAnchorRequestIdRef,
    searchAnchorRequestSequenceRef,
    searchAnchorMinimumViewportRevisionRef,
    searchRestoreCompletionTimerRef,
    searchRestoreKeyboardTimerRef,
    searchResultStartPendingRef,
    positionedSearchResultIdentityRef,
    renderedSearchActiveRef,
    rawSearchActiveRef,
  };
}
