/** 検索操作と復元予約の外部依存を明示し、中核処理から分離する。 */
import { useCallback, useEffect } from "react";
import { Keyboard, Platform } from "react-native";
import type { FavoriteResponseSearch } from "@/functions/common/favoriteSearch";
import { hasSearchQuery } from "@/functions/common/searchQuery";
import { traceThreadLayout } from "@/functions/thread/threadLayoutTrace";
import { getThreadSearchQueryTransition } from "@/functions/thread/threadSearchPosition";
import type { StoredSearchReturnPosition } from "./threadReadRestore";
import {
  clearTimer,
  SEARCH_RESTORE_KEYBOARD_FALLBACK_DELAY,
  SEARCH_RESTORE_VIEWPORT_SETTLE_DELAY,
} from "./threadScreenTiming";
import type { ThreadScreenRuntime } from "./useThreadScreenRuntime";

type SearchDependencies = Pick<
  ThreadScreenRuntime,
  | "query"
  | "setQuery"
  | "searchFilters"
  | "setSearchFilters"
  | "setSearchRestoreViewportReady"
  | "setSearchAnchorRequestId"
  | "setSearchOrMode"
  | "searchRegexMode"
  | "setSearchRegexMode"
  | "searchVisible"
  | "listRef"
  | "searchInputRef"
  | "searchOpenedRef"
  | "searchReturnPositionRef"
  | "searchRestorePendingRef"
  | "searchAnchorRequestIdRef"
  | "searchAnchorRequestSequenceRef"
  | "searchAnchorMinimumViewportRevisionRef"
  | "searchRestoreCompletionTimerRef"
  | "searchRestoreKeyboardTimerRef"
  | "searchResultStartPendingRef"
  | "positionedSearchResultIdentityRef"
  | "displayedDatRef"
  | "rawSearchActiveRef"
  | "urlRef"
  | "lastVisibleResponseRef"
  | "firstVisibleResponseRef"
  | "scrollOffsetRef"
  | "listViewportHeightRef"
  | "viewportWidthRef"
  | "postedResponseDispatchRef"
>;

/**
 * 検索の開始・解除・復元予約と、保存済み検索条件の適用を管理する。
 * @param runtime スレッド画面のうち検索が参照する状態と更新処理。
 * @param getLastBodyVisibleResponseNumber 現在の本文末尾に見えているレス番号を取得する処理。
 * @param invalidateScrollbarScroll 検索で表示データが切り替わる前に古いスクロール要求を破棄する処理。
 */
export function useThreadSearchOperations(
  {
    query,
    searchFilters,
    setSearchFilters,
    setQuery,
    setSearchRestoreViewportReady,
    setSearchAnchorRequestId,
    setSearchOrMode,
    searchRegexMode,
    setSearchRegexMode,
    searchVisible,
    listRef,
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
    displayedDatRef,
    rawSearchActiveRef,
    urlRef,
    lastVisibleResponseRef,
    firstVisibleResponseRef,
    scrollOffsetRef,
    listViewportHeightRef,
    viewportWidthRef,
    postedResponseDispatchRef,
  }: SearchDependencies,
  getLastBodyVisibleResponseNumber: () => number,
  invalidateScrollbarScroll: () => void,
) {
  /** keyboardDidHideを受け取れない端末向けの復元待機タイマーを取り消す。 */
  const cancelSearchRestoreKeyboardTimer = useCallback(() => {
    clearTimer(searchRestoreKeyboardTimerRef);
  }, [searchRestoreKeyboardTimerRef]);

  /** native応答が途切れた場合に検索復元を終了する最終タイマーを取り消す。 */
  const cancelSearchRestoreCompletionTimer = useCallback(() => {
    clearTimer(searchRestoreCompletionTimerRef);
  }, [searchRestoreCompletionTimerRef]);

  /** 現在のアンカー要求だけを取り消し、検索開始時の退避位置は維持する。 */
  const cancelSearchAnchorRequest = useCallback(() => {
    if (searchAnchorRequestIdRef.current === null) return;
    listRef.current?.interruptAnchorRequest();
    searchAnchorRequestIdRef.current = null;
    setSearchAnchorRequestId(null);
  }, [setSearchAnchorRequestId, searchAnchorRequestIdRef, listRef]);

  /** キーボード縮退後のレイアウト待機を終え、保存viewportとの到達確認を許可する。 */
  const markSearchRestoreViewportReady = useCallback(() => {
    setSearchRestoreViewportReady(true);
  }, [setSearchRestoreViewportReady]);

  /**
   * 現在のリスト世代以降へ、検索前アンカーの適用要求を発行する。
   * @param requireViewportChange 検索欄の着脱に伴う次のviewport更新を待つか。
   */
  const issueSearchAnchorRequest = useCallback(
    (requireViewportChange: boolean) => {
      searchAnchorRequestSequenceRef.current += 1;
      const currentViewportRevision = listRef.current?.getViewportRevision() ?? 0;
      searchAnchorMinimumViewportRevisionRef.current = currentViewportRevision + (requireViewportChange ? 1 : 0);
      searchAnchorRequestIdRef.current = searchAnchorRequestSequenceRef.current;
      setSearchAnchorRequestId(searchAnchorRequestIdRef.current);
    },
    [
      searchAnchorMinimumViewportRevisionRef,
      listRef,
      searchAnchorRequestIdRef,
      searchAnchorRequestSequenceRef,
      setSearchAnchorRequestId,
    ],
  );

  /** 明示的なレス移動やスレッド切替時に、検索前位置への復元予約を破棄する。 */
  const discardSearchReturnPosition = useCallback(() => {
    cancelSearchRestoreCompletionTimer();
    cancelSearchRestoreKeyboardTimer();
    searchReturnPositionRef.current = null;
    searchRestorePendingRef.current = false;
    searchResultStartPendingRef.current = false;
    positionedSearchResultIdentityRef.current = null;
    cancelSearchAnchorRequest();
    postedResponseDispatchRef.current({ paused: false, type: "search-pause-changed" });
  }, [
    cancelSearchAnchorRequest,
    cancelSearchRestoreCompletionTimer,
    cancelSearchRestoreKeyboardTimer,
    positionedSearchResultIdentityRef,
    postedResponseDispatchRef,
    searchRestorePendingRef,
    searchResultStartPendingRef,
    searchReturnPositionRef,
  ]);

  /** 現在見ている通常一覧のレスと、そのレス内の縦位置を退避する。 */
  const captureCurrentSearchPosition = useCallback((): StoredSearchReturnPosition => {
    const anchor = listRef.current?.getScrollAnchor() ?? null;
    const response = anchor ? displayedDatRef.current[anchor.index] : undefined;
    const anchoredResponseNumber = anchor ? Number(anchor.itemKey) : Number.NaN;
    return {
      url: urlRef.current,
      lastBodyVisibleResponseNumber: getLastBodyVisibleResponseNumber(),
      lastVisibleResponseNumber: lastVisibleResponseRef.current,
      viewportHeight: listViewportHeightRef.current,
      viewportWidth: viewportWidthRef.current,
      position: {
        responseNumber: Number.isFinite(anchoredResponseNumber)
          ? anchoredResponseNumber
          : (response?.index ?? firstVisibleResponseRef.current),
        offsetWithinResponse: anchor?.offsetWithinItem ?? 0,
        fallbackOffset: anchor?.offset ?? scrollOffsetRef.current,
      },
    };
  }, [
    getLastBodyVisibleResponseNumber,
    listRef,
    displayedDatRef,
    urlRef,
    lastVisibleResponseRef,
    firstVisibleResponseRef,
    scrollOffsetRef,
    listViewportHeightRef,
    viewportWidthRef,
  ]);

  /** キーボード縮退後に復元し、非通知端末でも有限時間後には必ず復元を再開する。 */
  const prepareSearchRestoreViewport = useCallback(() => {
    cancelSearchRestoreKeyboardTimer();
    // Androidの戻る操作はIMEだけを閉じ、入力フォーカスを残す。非表示のIMEの終了通知は待たない。
    const keyboardMayAffectViewport =
      Keyboard.isVisible() || (Platform.OS !== "android" && searchInputRef.current?.isFocused() === true);
    setSearchRestoreViewportReady(!keyboardMayAffectViewport);
    traceThreadLayout("search-keyboard-wait", {
      keyboardVisible: Keyboard.isVisible(),
      inputFocused: searchInputRef.current?.isFocused() === true,
      waiting: keyboardMayAffectViewport,
    });
    Keyboard.dismiss();
    if (!keyboardMayAffectViewport) return;
    searchRestoreKeyboardTimerRef.current = setTimeout(() => {
      searchRestoreKeyboardTimerRef.current = null;
      if (searchRestorePendingRef.current) markSearchRestoreViewportReady();
    }, SEARCH_RESTORE_KEYBOARD_FALLBACK_DELAY);
  }, [
    cancelSearchRestoreKeyboardTimer,
    markSearchRestoreViewportReady,
    searchRestoreKeyboardTimerRef,
    searchRestorePendingRef,
    setSearchRestoreViewportReady,
    searchInputRef,
  ]);

  /**
   * 検索語を更新し、検索欄を経由しない開始時だけ通常一覧の位置を退避する。
   *
   * @param nextQuery 次に表示する検索語。
   * @param restorePositionOnClear 空にした際に検索前位置へ戻すか。
   * @param nextRegexMode 次の入力を正規表現として扱うか。
   * @param nextFilters 次に適用する一時フィルター。
   */
  const updateSearchQuery = useCallback(
    (
      nextQuery: string,
      restorePositionOnClear = true,
      nextRegexMode = searchRegexMode,
      nextFilters = searchFilters,
    ) => {
      const nextSearchActive = nextFilters.length > 0 || hasSearchQuery(nextQuery, nextRegexMode);
      if (nextSearchActive) cancelSearchRestoreKeyboardTimer();
      const transition = getThreadSearchQueryTransition(
        nextSearchActive,
        searchReturnPositionRef.current !== null,
        restorePositionOnClear,
      );
      if (nextSearchActive) {
        postedResponseDispatchRef.current({ paused: true, type: "search-pause-changed" });
      }
      if (transition.captureReturnPosition) {
        searchReturnPositionRef.current = captureCurrentSearchPosition();
      }

      if (transition.discardReturnPosition) {
        discardSearchReturnPosition();
      } else {
        searchRestorePendingRef.current = transition.restorePending;
        if (transition.restorePending) issueSearchAnchorRequest(false);
      }
      if (nextSearchActive) {
        searchOpenedRef.current = true;
        cancelSearchAnchorRequest();
      }
      if (transition.scheduleResultStart) searchResultStartPendingRef.current = true;
      if (transition.cancelResultStart) {
        searchResultStartPendingRef.current = false;
        positionedSearchResultIdentityRef.current = null;
      }

      invalidateScrollbarScroll();
      rawSearchActiveRef.current = nextSearchActive;
      if (nextFilters !== searchFilters) setSearchFilters(nextFilters);
      setQuery(nextQuery);
    },
    [
      cancelSearchRestoreKeyboardTimer,
      cancelSearchAnchorRequest,
      captureCurrentSearchPosition,
      discardSearchReturnPosition,
      invalidateScrollbarScroll,
      issueSearchAnchorRequest,
      searchRegexMode,
      searchReturnPositionRef,
      positionedSearchResultIdentityRef,
      searchOpenedRef,
      postedResponseDispatchRef,
      rawSearchActiveRef,
      searchResultStartPendingRef,
      searchRestorePendingRef,
      setQuery,
      searchFilters,
      setSearchFilters,
    ],
  );

  /** フィルター単独でも通常の語句検索と同様に位置を退避・復元する。 */
  const toggleSearchFilter = useCallback(
    (filter: (typeof searchFilters)[number]) => {
      const next = searchFilters.includes(filter)
        ? searchFilters.filter((value) => value !== filter)
        : [...searchFilters, filter];
      updateSearchQuery(query, true, searchRegexMode, next);
    },
    [query, searchFilters, searchRegexMode, updateSearchQuery],
  );

  /** 検索終了とレスへのジャンプでは語句とフィルターを一緒に解除する。 */
  const clearSearchConditions = useCallback(
    (restore = true) => updateSearchQuery("", restore, searchRegexMode, []),
    [searchRegexMode, updateSearchQuery],
  );

  /** 正規表現モードを切り替え、同じ入力を新しい条件として検索位置状態へ反映する。 */
  const changeSearchRegexMode = useCallback(
    (enabled: boolean) => {
      setSearchRegexMode(enabled);
      if (enabled) setSearchOrMode(false);
      updateSearchQuery(query, true, enabled);
    },
    [query, updateSearchQuery, setSearchOrMode, setSearchRegexMode],
  );

  /** 保存済み検索の入力とモードを一度に適用する。 */
  const applyFavoriteSearch = useCallback(
    (favorite: FavoriteResponseSearch) => {
      setSearchRegexMode(favorite.regexMode);
      setSearchOrMode(favorite.orMode);
      updateSearchQuery(favorite.query, true, favorite.regexMode);
    },
    [updateSearchQuery, setSearchRegexMode, setSearchOrMode],
  );

  useEffect(() => {
    // Androidは入力欄のマウント時にautoFocusでIMEを要求し、次フレームを待たない。
    if (!searchVisible || Platform.OS === "android") return;
    const animationFrame = requestAnimationFrame(() => searchInputRef.current?.focus());
    return () => cancelAnimationFrame(animationFrame);
  }, [searchVisible, searchInputRef]);

  useEffect(() => {
    const subscription = Keyboard.addListener("keyboardDidHide", () => {
      if (!searchRestorePendingRef.current) return;
      cancelSearchRestoreKeyboardTimer();
      searchRestoreKeyboardTimerRef.current = setTimeout(() => {
        searchRestoreKeyboardTimerRef.current = null;
        if (searchRestorePendingRef.current) markSearchRestoreViewportReady();
      }, SEARCH_RESTORE_VIEWPORT_SETTLE_DELAY);
    });
    return () => subscription.remove();
  }, [
    cancelSearchRestoreKeyboardTimer,
    markSearchRestoreViewportReady,
    searchRestoreKeyboardTimerRef,
    searchRestorePendingRef,
  ]);

  return {
    cancelSearchRestoreKeyboardTimer,
    cancelSearchRestoreCompletionTimer,
    cancelSearchAnchorRequest,
    issueSearchAnchorRequest,
    discardSearchReturnPosition,
    captureCurrentSearchPosition,
    prepareSearchRestoreViewport,
    updateSearchQuery,
    changeSearchRegexMode,
    applyFavoriteSearch,
    toggleSearchFilter,
    clearSearchConditions,
  };
}
