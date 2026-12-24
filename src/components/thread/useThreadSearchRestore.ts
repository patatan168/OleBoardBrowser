/** 検索結果の先頭合わせ、検索前位置の復帰、手動中断の寿命を管理する。 */
import { useCallback, useEffect, useLayoutEffect, useMemo } from "react";
import type { TreeResponse } from "@/functions/thread/createResponseTree";
import { resolvePostedResponsePullUpAction } from "@/functions/thread/pullUpRefresh";
import { traceThreadLayout } from "@/functions/thread/threadLayoutTrace";
import {
  createThreadSearchResultIdentity,
  resolveThreadSearchAnchorInterruption,
  resolveThreadSearchRestoreTarget,
  shouldPositionThreadSearchResultAtStart,
  shouldRestoreThreadSearchPosition,
} from "@/functions/thread/threadSearchPosition";
import type {
  ThreadVirtualizedListAnchorInterruptionReason,
  ThreadVirtualizedListAnchorRequest,
} from "./ThreadVirtualizedList";
import type {
  ThreadPresentationCoreDependencies,
  ThreadPresentationRuntimeDependencies,
} from "./threadScreenDependencies";
import { clearTimer, SEARCH_RESTORE_COMPLETION_FALLBACK_DELAY } from "./threadScreenTiming";

/** 元の要求・ビューポート・一覧が揃った場合だけ、検索前のレス内位置への復帰を確定する。 */
export function useThreadSearchRestore(
  runtime: ThreadPresentationRuntimeDependencies,
  core: ThreadPresentationCoreDependencies,
  displayedDat: readonly TreeResponse[],
) {
  const {
    url,
    searchRestoreViewportReady,
    searchAnchorRequestId,
    searchOrMode,
    searchRegexMode,
    rawSearchActive,
    searchTerms,
    renderedSearchActive,
    searchFilters,
    searchVisible,
    refreshing,
    viewportWidth,
    viewportHeight,
    initialListPosition,
    listRef,
    searchReturnPositionRef,
    searchRestorePendingRef,
    searchAnchorRequestIdRef,
    searchAnchorMinimumViewportRevisionRef,
    searchRestoreCompletionTimerRef,
    searchResultStartPendingRef,
    positionedSearchResultIdentityRef,
    listScrollActiveRef,
    scrollOffsetRef,
    pullUpRevealDistanceRef,
    pullUpSettleTimerRef,
    refreshingRef,
    postedResponseEndSessionRef,
    genericContentEndRuntimeRef,
    postedResponseSessionRevision,
    pendingLatestJumpRef,
    pendingLatestJumpOwnerRef,
  } = runtime;
  const {
    invalidateScrollbarScroll,
    cancelSearchAnchorRequest,
    cancelSearchRestoreCompletionTimer,
    discardSearchReturnPosition,
    updateActivityScrollbarMetrics,
    scrollToLatestResponse,
    handleListScrollEnd,
  } = core;
  const searchResultIdentity = useMemo(
    () => createThreadSearchResultIdentity(searchOrMode, searchTerms, searchRegexMode, searchFilters),
    [searchOrMode, searchRegexMode, searchTerms, searchFilters],
  );

  /** 通常一覧と同じrenderで、検索開始時のレス内位置を仮想リストへ渡す。 */
  const searchListAnchorRequest = useMemo<ThreadVirtualizedListAnchorRequest | null>(() => {
    if (
      searchAnchorRequestId === null ||
      rawSearchActive ||
      renderedSearchActive ||
      refreshing ||
      pendingLatestJumpRef.current
    ) {
      return null;
    }
    const storedPosition = searchReturnPositionRef.current;
    if (!storedPosition || storedPosition.url !== url) return null;
    const target = resolveThreadSearchRestoreTarget(storedPosition.position, displayedDat);
    const viewportReturned =
      storedPosition.viewportHeight <= 0 ||
      storedPosition.viewportWidth !== viewportWidth ||
      Math.abs(viewportHeight - storedPosition.viewportHeight) < 0.5;
    return {
      canExpire: !searchVisible && searchRestorePendingRef.current && searchRestoreViewportReady,
      canSettle: !searchVisible && searchRestorePendingRef.current && searchRestoreViewportReady && viewportReturned,
      fallbackOffset: storedPosition.position.fallbackOffset,
      id: searchAnchorRequestId,
      itemKey: target.responseNumber === null ? null : String(target.responseNumber),
      minimumViewportRevision: searchAnchorMinimumViewportRevisionRef.current,
      offsetWithinItem: target.offsetWithinResponse,
      suspendOnUserScroll: true,
    };
  }, [
    displayedDat,
    rawSearchActive,
    refreshing,
    searchAnchorRequestId,
    searchRestoreViewportReady,
    renderedSearchActive,
    searchVisible,
    url,
    viewportHeight,
    viewportWidth,
    searchReturnPositionRef.current,
    searchRestorePendingRef.current,
    searchAnchorMinimumViewportRevisionRef.current,
    pendingLatestJumpRef.current,
  ]);

  /** 現在の要求を実位置で終了し、スクロール指標と既読保存を再開する。 */
  const finishSearchAnchorRestore = useCallback(
    (requestId: number) => {
      if (
        requestId !== searchAnchorRequestIdRef.current ||
        searchVisible ||
        rawSearchActive ||
        renderedSearchActive ||
        refreshingRef.current ||
        !searchRestoreViewportReady ||
        !searchRestorePendingRef.current
      ) {
        return;
      }
      const storedPosition = searchReturnPositionRef.current;
      if (!storedPosition || storedPosition.url !== url) return;
      scrollOffsetRef.current = listRef.current?.getScrollAnchor()?.offset ?? scrollOffsetRef.current;
      traceThreadLayout("search-anchor-restore-finish", { requestId });
      discardSearchReturnPosition();
      listRef.current?.recomputeViewableItems();
      updateActivityScrollbarMetrics();
      handleListScrollEnd();
    },
    [
      discardSearchReturnPosition,
      handleListScrollEnd,
      rawSearchActive,
      searchRestoreViewportReady,
      renderedSearchActive,
      searchVisible,
      updateActivityScrollbarMetrics,
      url,
      listRef.current?.recomputeViewableItems,
      scrollOffsetRef.current,
      scrollOffsetRef,
      searchRestorePendingRef.current,
      searchReturnPositionRef.current,
      searchAnchorRequestIdRef.current,
      refreshingRef.current,
      listRef.current?.getScrollAnchor,
    ],
  );

  /** native実位置が安定した現在の要求だけを完了し、検索前位置の退避を破棄する。 */
  const handleSearchAnchorSettled = useCallback(
    (requestId: number) => {
      const storedPosition = searchReturnPositionRef.current;
      if (!storedPosition || storedPosition.url !== url) return;
      if (
        storedPosition.viewportWidth === viewportWidth &&
        storedPosition.viewportHeight > 0 &&
        Math.abs(viewportHeight - storedPosition.viewportHeight) >= 0.5
      ) {
        return;
      }
      finishSearchAnchorRestore(requestId);
    },
    [finishSearchAnchorRestore, url, viewportHeight, viewportWidth, searchReturnPositionRef.current],
  );

  /** 手動スクロールを優先し、検索欄表示中は復帰位置を残したまま表示固定だけを解除する。 */
  const handleSearchAnchorInterrupted = useCallback(
    (requestId: number, reason: ThreadVirtualizedListAnchorInterruptionReason) => {
      if (requestId !== searchAnchorRequestIdRef.current) return;
      const action = resolveThreadSearchAnchorInterruption(searchVisible, reason);
      if (action === "cancel-anchor") cancelSearchAnchorRequest();
      else if (action === "finish-restore") finishSearchAnchorRestore(requestId);
      else discardSearchReturnPosition();
    },
    [
      cancelSearchAnchorRequest,
      discardSearchReturnPosition,
      finishSearchAnchorRestore,
      searchVisible,
      searchAnchorRequestIdRef.current,
    ],
  );

  /** 子のlayout通知もnativeスクロール通知も途切れた場合は、実位置を採用して復元セッションを閉じる。 */
  useEffect(() => {
    cancelSearchRestoreCompletionTimer();
    if (
      searchAnchorRequestId === null ||
      searchVisible ||
      rawSearchActive ||
      renderedSearchActive ||
      refreshing ||
      !searchRestoreViewportReady ||
      !searchRestorePendingRef.current
    ) {
      return;
    }
    const requestId = searchAnchorRequestId;
    searchRestoreCompletionTimerRef.current = setTimeout(() => {
      searchRestoreCompletionTimerRef.current = null;
      finishSearchAnchorRestore(requestId);
    }, SEARCH_RESTORE_COMPLETION_FALLBACK_DELAY);
    return cancelSearchRestoreCompletionTimer;
  }, [
    cancelSearchRestoreCompletionTimer,
    finishSearchAnchorRestore,
    rawSearchActive,
    refreshing,
    searchAnchorRequestId,
    searchRestoreViewportReady,
    renderedSearchActive,
    searchVisible,
    searchRestoreCompletionTimerRef,
    searchRestorePendingRef.current,
  ]);

  /** 新しい検索条件の結果が描画された同じフレームで、最初の結果を一覧上端へ揃える。 */
  useLayoutEffect(() => {
    if (searchResultIdentity === null) {
      positionedSearchResultIdentityRef.current = null;
      return;
    }
    if (
      !shouldPositionThreadSearchResultAtStart(
        searchResultStartPendingRef.current,
        rawSearchActive,
        searchResultIdentity,
        positionedSearchResultIdentityRef.current,
      ) ||
      refreshing ||
      initialListPosition?.url !== url
    ) {
      return;
    }

    const list = listRef.current;
    if (!list) return;
    clearTimer(pullUpSettleTimerRef);
    pullUpRevealDistanceRef.current = 0;
    invalidateScrollbarScroll();
    listScrollActiveRef.current = false;
    scrollOffsetRef.current = 0;
    // 先頭への移動は子リストが検索結果の配置と同時に行う。
    list.recomputeViewableItems();
    searchResultStartPendingRef.current = false;
    positionedSearchResultIdentityRef.current = searchResultIdentity;
    updateActivityScrollbarMetrics();
  }, [
    initialListPosition?.url,
    invalidateScrollbarScroll,
    rawSearchActive,
    refreshing,
    searchResultIdentity,
    updateActivityScrollbarMetrics,
    url,
    searchResultStartPendingRef.current,
    positionedSearchResultIdentityRef,
    searchResultStartPendingRef,
    scrollOffsetRef,
    listScrollActiveRef,
    pullUpRevealDistanceRef,
    pullUpSettleTimerRef,
    listRef.current,
  ]);

  /** 検索解除と同時に予約された明示的な末尾移動だけを、通常一覧へ適用する。 */
  useLayoutEffect(() => {
    if (
      !shouldRestoreThreadSearchPosition(searchRestorePendingRef.current, rawSearchActive, renderedSearchActive) ||
      refreshing ||
      initialListPosition?.url !== url
    ) {
      return;
    }

    const storedPosition = searchReturnPositionRef.current;
    const list = listRef.current;
    if (!storedPosition || storedPosition.url !== url) {
      discardSearchReturnPosition();
      return;
    }
    const postedSession = postedResponseEndSessionRef.current.session;
    if (postedResponseSessionRevision < 0) return;
    const postedAction = resolvePostedResponsePullUpAction({
      currentPhase: postedSession?.phase ?? null,
      retryActive: postedSession?.postRefreshActive ?? false,
      startedWithIntent: postedSession !== null,
    });
    if (postedAction === "suppress") return;
    if (postedAction === "resume-end") {
      if (!searchRestoreViewportReady) return;
      pendingLatestJumpRef.current = false;
      discardSearchReturnPosition();
      return;
    }
    if (!list || !pendingLatestJumpRef.current) return;

    clearTimer(pullUpSettleTimerRef);
    pullUpRevealDistanceRef.current = 0;
    invalidateScrollbarScroll();
    listScrollActiveRef.current = false;
    const pendingOwner = pendingLatestJumpOwnerRef.current;
    if (genericContentEndRuntimeRef.current?.owner !== pendingOwner && scrollToLatestResponse(pendingOwner) === null) {
      return;
    }
    if (!searchRestoreViewportReady) return;
    pendingLatestJumpRef.current = false;
    discardSearchReturnPosition();
  }, [
    discardSearchReturnPosition,
    initialListPosition?.url,
    invalidateScrollbarScroll,
    postedResponseSessionRevision,
    rawSearchActive,
    refreshing,
    searchRestoreViewportReady,
    renderedSearchActive,
    scrollToLatestResponse,
    url,
    pendingLatestJumpRef,
    pullUpSettleTimerRef,
    listRef.current,
    searchReturnPositionRef.current,
    pendingLatestJumpOwnerRef.current,
    pullUpRevealDistanceRef,
    postedResponseEndSessionRef.current.session,
    listScrollActiveRef,
    genericContentEndRuntimeRef.current?.owner,
    searchRestorePendingRef.current,
  ]);

  return { searchResultIdentity, searchListAnchorRequest, handleSearchAnchorSettled, handleSearchAnchorInterrupted };
}
