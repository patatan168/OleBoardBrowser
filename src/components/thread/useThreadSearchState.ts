/** 検索条件・検索復帰の状態と参照を画面インスタンス内で所有する。 */

import { useMemo, useRef, useState } from "react";
import type { TextInput } from "react-native";
import { getSearchRegexError, hasSearchQuery } from "@/functions/common/searchQuery";
import { prepareThreadResponseSearch } from "@/functions/thread/responseSearchMatcher";
import type { ThreadSearchFilter } from "@/functions/thread/threadSearchFilters";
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
  const [searchFilters, setSearchFilters] = useState<readonly ThreadSearchFilter[]>([]);
  const renderedSearchQuery = useRenderedSearchQuery(query);
  const { normalizedSearchQuery, searchTerms, searchMatcher } = useMemo(
    () => prepareThreadResponseSearch(renderedSearchQuery, searchOrMode, searchRegexMode),
    [renderedSearchQuery, searchOrMode, searchRegexMode],
  );
  const searchRegexError = useMemo(
    () => (searchRegexMode ? getSearchRegexError(query) : null),
    [query, searchRegexMode],
  );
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
  const rawSearchActive = searchFilters.length > 0 || hasSearchQuery(query, searchRegexMode);
  const renderedSearchActive = searchMatcher !== null || searchFilters.length > 0;
  const renderedSearchActiveRef = useRef(renderedSearchActive);
  const rawSearchActiveRef = useRef(rawSearchActive);
  rawSearchActiveRef.current = rawSearchActive;
  renderedSearchActiveRef.current = renderedSearchActive;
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
    renderedSearchActive,
    searchFilters,
    setSearchFilters,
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
