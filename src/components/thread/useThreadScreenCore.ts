/** 検索・閲覧位置・末尾遷移の操作を、必要な画面状態へ接続する。 */
import { totalMemory } from "expo-device";
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef } from "react";
import { BackHandler, Platform } from "react-native";
import { useGestureFeedback } from "@/components/navigation/GestureFeedbackProvider";
import type {
  ThreadVirtualizedListContentEndNavigationSnapshot,
  ThreadVirtualizedViewToken,
} from "@/components/thread/ThreadVirtualizedList";
import { fetchBoardDefaultName } from "@/functions/board/fetchBoardDefaultName";
import type { TreeResponse } from "@/functions/thread/createResponseTree";
import type { EdgeNavigationGesturePhase } from "@/functions/thread/edgeNavigationGesture";
import {
  createPostedResponseEndSessionState,
  isPostedResponseEndSessionLocked,
  type PostedResponseEndSessionEvent,
  reducePostedResponseEndSession,
} from "@/functions/thread/postedResponseEndSession";
import type { ResponseEndNavigationEffect, ResponseEndNavigationOwner } from "@/functions/thread/responseEndNavigation";
import {
  reduceScrollGestureLifecycle,
  type ScrollGestureLifecycleEvent,
} from "@/functions/thread/scrollGestureLifecycle";
import { recordThreadHistory } from "@/functions/thread/threadCache";
import { traceThreadLayout } from "@/functions/thread/threadLayoutTrace";
import { loadThreadReadPosition } from "@/functions/thread/threadReadPosition";
import { getThreadDrawDistance } from "@/functions/thread/threadRenderBudget";
import type { InitialEndRestoreRuntime } from "./threadReadRestore";
import type { ThreadCoreRuntimeDependencies } from "./threadScreenDependencies";
import { clearTimer } from "./threadScreenTiming";
import { useThreadMediaGesture } from "./useThreadMediaGesture";
import { useThreadReadPositionSave } from "./useThreadReadPositionSave";
import { useThreadSearchOperations } from "./useThreadSearchOperations";

/**
 * 検索状態、閲覧位置、末尾遷移の基礎ランタイムを構成する。
 * @param runtime この処理が利用する画面状態と参照。
 * @returns 読み込み・表示・スクロール制御が利用する操作と状態。
 */
export function useThreadScreenCore(runtime: ThreadCoreRuntimeDependencies) {
  const showGestureFeedback = useGestureFeedback();
  const {
    title,
    url,
    boardUrl,
    interactionSettings,
    ngRules,
    onBack,
    offline,
    ephemeral,
    parsedDat,
    setparsedDat,
    setBoardDefaultNameResolution,
    setPopupHistory,
    popupState,
    setError,
    setErrorSummary,
    setRefreshNotice,
    setQuery,
    searchVisible,
    setSearchVisible,
    composerVisible,
    setComposerVisible,
    responseActionTarget,
    setResponseActionTarget,
    linkActionTarget,
    setLinkActionTarget,
    setRevealedNgIndexes,
    setRefreshing,
    setTreeMode,
    viewportHeight,
    setStoredReadPosition,
    storedReadPositionRef,
    setRefreshedReadBoundaryResponseNumber,
    setInitialListPosition,
    initialThreadLoadResolution,
    setInitialThreadLoadResolution,
    setInitialRenderReady,
    setInitialScrollbarPositionReady,
    listRef,
    searchOpenedRef,
    searchReturnPositionRef,
    searchRestorePendingRef,
    renderedSearchActiveRef,
    activityScrollbarRef,
    parsedDatRef,
    displayedDatRef,
    rawSearchActiveRef,
    urlRef,
    restoreCompletedRef,
    initialThreadLoadResolvedRef,
    initialThreadScopeUrlRef,
    initialEndRestoreRuntimeRef,
    initialEndRestoreSequenceRef,
    initialEndRestoreTimerRef,
    readMarkerResponseNumberRef,
    readBoundaryResponseNumberRef,
    readBoundaryMarkerLayoutRef,
    lastVisibleResponseRef,
    firstVisibleResponseRef,
    firstVisibleListIndexRef,
    lastVisibleListIndexRef,
    listScrollActiveRef,
    scrollOffsetRef,
    edgeNavigationBlockedRef,
    edgeNavigationGestureCapturedRef,
    edgeNavigationGesturePhaseRef,
    mediaEdgeNavigationTouchRef,
    scrollbarSettleTokenRef,
    pendingScrollbarTargetRef,
    displayedDatSourceRef,
    pullUpGestureRef,
    pullUpRevealDistanceRef,
    pullUpSettleTimerRef,
    scrollGestureReleaseTimerRef,
    scrollGestureLifecycleRef,
    postRefreshTimerRef,
    refreshLayoutFrameRef,
    refreshGenerationRef,
    refreshingRef,
    postedResponseEndSessionRef,
    postedResponseGestureSessionIdRef,
    postedResponseRefreshContextRef,
    genericContentEndRuntimeRef,
    contentEndNavigationSnapshotRef,
    postedResponseDispatchRef,
    postedResponseEffectRef,
    scrollGestureDispatchRef,
    scrollGestureEffectRef,
    releasePullUpDisplayRef,
    finishScrollGestureRef,
    startPostedResponseRefreshRef,
    setPostedResponseSessionRevision,
    pendingLatestJumpRef,
    pendingFirstJumpRef,
    pendingResponseJumpRef,
    viewModeRef,
  } = runtime;
  const {
    getLastBodyVisibleResponseNumber,
    scheduleReadPositionSave,
    flushReadPosition,
    cancelIdleReadPositionFlush,
    pauseReadPositionSave,
    discardReadPositionSave,
  } = useThreadReadPositionSave(runtime);

  useEffect(() => {
    if (offline) return;
    const controller = new AbortController();
    void fetchBoardDefaultName(boardUrl, controller.signal)
      .then((value) => setBoardDefaultNameResolution({ boardUrl, value }))
      .catch(() => {
        // 名無し名を確認できない間は、誤って板デフォルト名をリンク化しない。
      });
    return () => controller.abort();
  }, [boardUrl, offline, setBoardDefaultNameResolution]);

  /** 検索や画面切り替えの後に、旧一覧のつまみ移動を適用しない。 */
  const invalidateScrollbarScroll = useCallback(() => {
    scrollbarSettleTokenRef.current += 1;
    pendingScrollbarTargetRef.current = null;
  }, [pendingScrollbarTargetRef, scrollbarSettleTokenRef]);

  const {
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
  } = useThreadSearchOperations(runtime, getLastBodyVisibleResponseNumber, invalidateScrollbarScroll);

  /** 曲げジェスチャーの表示状態を、方向が変わった場合だけ更新する。 */
  const updateEdgeNavigationGesturePhase = useCallback(
    (phase: EdgeNavigationGesturePhase) => {
      if (edgeNavigationGesturePhaseRef.current === phase) return;
      edgeNavigationGesturePhaseRef.current = phase;
      showGestureFeedback(phase === "up" || phase === "down" ? phase : null);
    },
    [edgeNavigationGesturePhaseRef, showGestureFeedback],
  );

  /** 曲げ操作が終わった場合や、子の横スクロールだけで終わった場合に方向表示を閉じる。 */
  const clearEdgeNavigationGesturePhase = useCallback(() => {
    edgeNavigationBlockedRef.current = false;
    updateEdgeNavigationGesturePhase(null);
  }, [updateEdgeNavigationGesturePhase, edgeNavigationBlockedRef]);

  /** 子の横スクロールだけでタッチが終わった場合に、右方向の予告表示を閉じる。 */
  const finishUncapturedEdgeNavigationGesture = useCallback(() => {
    if (!edgeNavigationGestureCapturedRef.current && !mediaEdgeNavigationTouchRef.current) {
      clearEdgeNavigationGesturePhase();
    }
  }, [clearEdgeNavigationGesturePhase, edgeNavigationGestureCapturedRef.current, mediaEdgeNavigationTouchRef.current]);

  useEffect(() => {
    if (!interactionSettings.edgeNavigationGestureEnabled) clearEdgeNavigationGesturePhase();
  }, [clearEdgeNavigationGesturePhase, interactionSettings.edgeNavigationGestureEnabled]);

  /** 複数サムネイルの横送りを維持しながら、同じ曲げ軌道だけを並行して認識する。 */
  const { mediaGestureTouchHandlers } = useThreadMediaGesture(runtime, {
    clearEdgeNavigationGesturePhase,
    updateEdgeNavigationGesturePhase,
  });
  // 総RAMは起動中に変わらない値を使い、スクロール中に保持範囲を伸縮させない。
  const threadDrawDistance = useMemo(() => getThreadDrawDistance(viewportHeight, totalMemory), [viewportHeight]);

  /** 現在の取得エラーと通常利用者向け通知を閉じる。 */
  const dismissError = useCallback(() => {
    setError(null);
    setErrorSummary(null);
  }, [setError, setErrorSummary]);

  /** 成功通知との重なりを解除し、詳細エラーと短い案内を同時に記録する。 */
  const reportError = useCallback(
    (summary: string, detail: string) => {
      setRefreshNotice(null);
      setErrorSummary(summary);
      setError(detail);
    },
    [setErrorSummary, setError, setRefreshNotice],
  );

  /** レス更新結果の一時通知を閉じる。 */
  const dismissRefreshNotice = useCallback(() => setRefreshNotice(null), [setRefreshNotice]);

  const ngRevealResetKey = useMemo(() => `${url}:${JSON.stringify(ngRules)}`, [ngRules, url]);
  useEffect(() => {
    if (ngRevealResetKey) setRevealedNgIndexes(new Set());
  }, [ngRevealResetKey, setRevealedNgIndexes]);

  /** 反映の直前に仮想リストからレス位置と本文寸法を読む。 */
  const readActivityScrollbarMetrics = useCallback(() => listRef.current?.getScrollbarMetrics(), [listRef]);

  /** 同じフレームで重複する一覧通知を、カスタムスクロールバーの1回の計算へまとめる。 */
  const updateActivityScrollbarMetrics = useCallback(() => {
    activityScrollbarRef.current?.updateResponseMetrics(readActivityScrollbarMetrics);
  }, [activityScrollbarRef, readActivityScrollbarMetrics]);

  /** ユーザーの別操作を優先し、初期末尾追従を現在位置で終了する。 */
  const interruptInitialEndRestoreAtCurrentPosition = useCallback(() => {
    const runtime = initialEndRestoreRuntimeRef.current;
    traceThreadLayout("initial-end-interrupt", {
      restoreCompleted: restoreCompletedRef.current,
      runtimeActive: runtime !== null,
    });
    initialEndRestoreSequenceRef.current += 1;
    clearTimer(initialEndRestoreTimerRef);
    initialEndRestoreRuntimeRef.current = null;
    const list = listRef.current;
    if (runtime) list?.interruptContentEndRequest("owner-cancelled");
    scrollOffsetRef.current = list?.getScrollAnchor()?.offset ?? scrollOffsetRef.current;
    list?.recomputeViewableItems();
    restoreCompletedRef.current = true;
    setInitialRenderReady(true);
    setInitialScrollbarPositionReady(true);
    return runtime !== null;
  }, [
    scrollOffsetRef,
    listRef.current,
    initialEndRestoreTimerRef,
    initialEndRestoreSequenceRef,
    initialEndRestoreRuntimeRef,
    setInitialRenderReady,
    setInitialScrollbarPositionReady,
    restoreCompletedRef,
  ]);

  /** 投稿レスを観測した時点で、位置保存と引っ張り更新の旧状態を末尾追従へ明示的に移譲する。 */
  const preparePostedResponseEndNavigation = useCallback(() => {
    interruptInitialEndRestoreAtCurrentPosition();
    discardReadPositionSave();
    // 検索中は投稿末尾へ移動しないため、検索結果で進行中の引き量を保持する。
    if (!postedResponseEndSessionRef.current.searchPaused) {
      clearTimer(pullUpSettleTimerRef);
      pullUpGestureRef.current = null;
      pullUpRevealDistanceRef.current = 0;
    }
    pendingFirstJumpRef.current = false;
    genericContentEndRuntimeRef.current = null;
  }, [
    postedResponseEndSessionRef,
    discardReadPositionSave,
    interruptInitialEndRestoreAtCurrentPosition,
    pullUpRevealDistanceRef,
    pullUpSettleTimerRef,
    genericContentEndRuntimeRef,
    pendingFirstJumpRef,
    pullUpGestureRef,
  ]);

  /** 共通gesture状態機械のtimer・終端effectを画面と子リストへ適用する。 */
  scrollGestureEffectRef.current = (effect) => {
    switch (effect.type) {
      case "CANCEL_TIMER":
        clearTimer(scrollGestureReleaseTimerRef);
        return;
      case "SCHEDULE_IDLE":
        clearTimer(scrollGestureReleaseTimerRef);
        scrollGestureReleaseTimerRef.current = setTimeout(() => {
          scrollGestureReleaseTimerRef.current = null;
          scrollGestureDispatchRef.current({
            offset: effect.fallbackOffset,
            sequence: effect.sequence,
            type: "IDLE_TIMEOUT",
          });
        }, effect.delayMs);
        return;
      case "FINISH":
        finishScrollGestureRef.current(effect);
        return;
    }
  };

  /** 全platformのscroll通知を純粋状態機械へ同期適用し、副作用を同じ順序で実行する。 */
  const dispatchScrollGestureEvent = useCallback(
    (event: ScrollGestureLifecycleEvent) => {
      const transition = reduceScrollGestureLifecycle(scrollGestureLifecycleRef.current, event);
      scrollGestureLifecycleRef.current = transition.state;
      for (const effect of transition.effects) scrollGestureEffectRef.current(effect);
      return transition.state;
    },
    [scrollGestureEffectRef.current, scrollGestureLifecycleRef],
  );
  scrollGestureDispatchRef.current = dispatchScrollGestureEvent;

  /** 投稿保護を含む現在gestureを明示中断し、子の補正状態も同時に確定する。 */
  const cancelPostedResponseGestureProtection = useCallback(
    (expectedSessionId?: number, releasePostedSession = true) => {
      const current = scrollGestureLifecycleRef.current;
      if (expectedSessionId !== undefined && current.active && current.postedSessionId !== expectedSessionId) {
        return false;
      }
      const matchedPostedGesture =
        current.active &&
        current.postedSessionId !== null &&
        (expectedSessionId === undefined || current.postedSessionId === expectedSessionId);
      if (matchedPostedGesture && releasePostedSession) {
        postedResponseDispatchRef.current({ type: "gesture-released" });
      }
      dispatchScrollGestureEvent(
        expectedSessionId === undefined
          ? { type: "CANCEL" }
          : { expectedPostedSessionId: expectedSessionId, type: "CANCEL" },
      );
      postedResponseGestureSessionIdRef.current = null;
      pullUpGestureRef.current = null;
      releasePullUpDisplayRef.current();
      listRef.current?.finishUserScroll();
      listScrollActiveRef.current = false;
      return true;
    },
    [
      dispatchScrollGestureEvent,
      listRef.current?.finishUserScroll,
      postedResponseDispatchRef.current,
      pullUpGestureRef,
      releasePullUpDisplayRef,
      listScrollActiveRef,
      scrollGestureLifecycleRef.current,
      postedResponseGestureSessionIdRef,
    ],
  );

  /** 検索・更新等へ所有権を移す前に、投稿sessionは保持したまま現在dragだけを中断する。 */
  const cancelActiveScrollGesture = useCallback(() => {
    cancelPostedResponseGestureProtection();
  }, [cancelPostedResponseGestureProtection]);

  /** 投稿後セッションの純粋遷移を同期適用し、古いrequestIdの副作用を次要求へ漏らさない。 */
  const dispatchPostedResponseEndEvent = useCallback(
    (event: PostedResponseEndSessionEvent) => {
      const transition = reducePostedResponseEndSession(postedResponseEndSessionRef.current, event);
      if (transition.state !== postedResponseEndSessionRef.current) {
        postedResponseEndSessionRef.current = transition.state;
        setPostedResponseSessionRevision((current) => current + 1);
      }
      for (const effect of transition.effects) postedResponseEffectRef.current(effect);
      return transition.state;
    },
    [setPostedResponseSessionRevision, postedResponseEndSessionRef, postedResponseEffectRef.current],
  );
  postedResponseDispatchRef.current = dispatchPostedResponseEndEvent;

  postedResponseEffectRef.current = (effect) => {
    switch (effect.type) {
      case "start-post-refresh":
        if (postedResponseRefreshContextRef.current?.sessionId === effect.sessionId) {
          startPostedResponseRefreshRef.current(effect.sessionId);
        }
        return;
      case "stop-post-refresh":
        if (postedResponseRefreshContextRef.current?.sessionId === effect.sessionId) {
          clearTimer(postRefreshTimerRef);
        }
        return;
      case "prepare-content-end":
        preparePostedResponseEndNavigation();
        return;
      case "request-content-end": {
        const requestId = listRef.current?.scrollToEnd("posted-response") ?? null;
        postedResponseDispatchRef.current(
          requestId === null
            ? { sessionId: effect.sessionId, type: "end-request-unavailable" }
            : { requestId, sessionId: effect.sessionId, type: "end-request-started" },
        );
        return;
      }
      case "set-read-boundary":
        setRefreshedReadBoundaryResponseNumber(effect.responseCount);
        return;
      case "interrupt-content-end":
        listRef.current?.interruptContentEndRequest("owner-cancelled", effect.requestId);
        return;
      case "session-ended":
        if (postedResponseRefreshContextRef.current?.sessionId === effect.sessionId) {
          postedResponseRefreshContextRef.current = null;
          clearTimer(postRefreshTimerRef);
        }
        cancelPostedResponseGestureProtection(effect.sessionId);
        return;
    }
  };

  /** どのDAT取得経路でも、現在の投稿世代が要求するレス数へ到達したことを観測する。 */
  const observePostedResponseCount = useCallback(
    (responseCount: number) => {
      const session = postedResponseEndSessionRef.current.session;
      if (!session || session.url !== urlRef.current) return;
      postedResponseDispatchRef.current({
        responseCount,
        sessionId: session.id,
        type: "response-observed",
        url: session.url,
      });
    },
    [postedResponseEndSessionRef.current.session, postedResponseDispatchRef.current, urlRef.current],
  );

  /**
   * 明示移動では投稿セッション・専用再試行・子要求を同じ世代で一括終了する。
   * @param source つまみの連続移動では、競合するスクロール操作がある時だけ補正を確定する。
   */
  const cancelPostedResponseEndIntent = useCallback(
    (source?: "scrollbar") => {
      if (
        source !== "scrollbar" ||
        scrollGestureLifecycleRef.current.active ||
        listScrollActiveRef.current ||
        postedResponseGestureSessionIdRef.current !== null ||
        pullUpGestureRef.current !== null
      ) {
        cancelPostedResponseGestureProtection();
      }
      postedResponseDispatchRef.current({ type: "cancelled" });
      pendingLatestJumpRef.current = false;
    },
    [
      cancelPostedResponseGestureProtection,
      listScrollActiveRef,
      pendingLatestJumpRef,
      postedResponseDispatchRef,
      postedResponseGestureSessionIdRef,
      pullUpGestureRef,
      scrollGestureLifecycleRef,
    ],
  );

  /** 検索中は投稿末尾追従を破棄せず、検索復元が完了するまで一時停止する。 */
  const cancelPostedResponseEndIntentForSearchOpen = useCallback(() => {
    postedResponseDispatchRef.current({ paused: true, type: "search-pause-changed" });
  }, [postedResponseDispatchRef.current]);

  /** 通常の末尾要求を発行し、native到達前の可視通知・保存を要求ID単位で遮断する。 */
  const scrollToLatestResponse = useCallback(
    (owner: ResponseEndNavigationOwner = "latest-jump") => {
      const list = listRef.current;
      if (displayedDatRef.current.length === 0 || !list) return null;
      discardReadPositionSave();
      const requestId = list.scrollToEnd(owner);
      genericContentEndRuntimeRef.current = { owner, requestId };
      return requestId;
    },
    [discardReadPositionSave, displayedDatRef.current.length, listRef.current, genericContentEndRuntimeRef],
  );

  /** 画面内の先頭・末尾レスを記録し、終了イベントがない操作でも既読位置の保存を予約する。 */
  const handleViewableItemsChanged = useRef<
    (info: { viewableItems: ThreadVirtualizedViewToken<TreeResponse>[] }) => void
  >(({ viewableItems }) => {
    let lastVisibleResponse = 0;
    let firstVisibleResponse: number | null = null;
    let firstVisibleListIndex: number | null = null;
    let lastVisibleListIndex = 0;
    for (const token of viewableItems) {
      if (!token.isViewable) continue;
      lastVisibleResponse = Math.max(lastVisibleResponse, token.item.index);
      firstVisibleResponse = Math.min(firstVisibleResponse ?? token.item.index, token.item.index);
      firstVisibleListIndex = Math.min(firstVisibleListIndex ?? token.index, token.index);
      lastVisibleListIndex = Math.max(lastVisibleListIndex, token.index);
    }
    lastVisibleResponseRef.current = lastVisibleResponse;
    firstVisibleResponseRef.current = firstVisibleResponse;
    if (firstVisibleListIndex !== null) {
      firstVisibleListIndexRef.current = firstVisibleListIndex;
      lastVisibleListIndexRef.current = lastVisibleListIndex;
      if (!refreshingRef.current) {
        updateActivityScrollbarMetrics();
      }
    }
    if (lastVisibleResponse > 0) scheduleReadPositionSave(firstVisibleResponse);
  }).current;

  /** 慣性スクロール開始時は、ドラッグ終了直後に予約した保存を取り消す。 */
  const handleListMomentumBegin = useCallback(() => {
    listScrollActiveRef.current = true;
    if (
      postedResponseGestureSessionIdRef.current === null &&
      isPostedResponseEndSessionLocked(postedResponseEndSessionRef.current)
    ) {
      postedResponseDispatchRef.current({ type: "user-interrupted" });
    }
    interruptInitialEndRestoreAtCurrentPosition();
    scrollbarSettleTokenRef.current += 1;
    pauseReadPositionSave();
  }, [
    pauseReadPositionSave,
    interruptInitialEndRestoreAtCurrentPosition,
    scrollbarSettleTokenRef,
    postedResponseEndSessionRef.current,
    listScrollActiveRef,
    postedResponseGestureSessionIdRef.current,
    postedResponseDispatchRef.current,
  ]);

  /** 保存位置は確定させず、ドラッグ中の表示状態だけを終了する。 */
  const finishListScrollActivity = useCallback(() => {
    listScrollActiveRef.current = false;
  }, [listScrollActiveRef]);

  /** スクロールが止まった時だけ、最後に見えていたレス位置の保存を予約する。 */
  const handleListScrollEnd = useCallback(() => {
    finishListScrollActivity();
    if (initialEndRestoreRuntimeRef.current?.overlayReleased) {
      interruptInitialEndRestoreAtCurrentPosition();
    }
    if (
      !restoreCompletedRef.current ||
      initialEndRestoreRuntimeRef.current !== null ||
      genericContentEndRuntimeRef.current !== null ||
      listRef.current?.isContentEndNavigationPending() === true ||
      isPostedResponseEndSessionLocked(postedResponseEndSessionRef.current) ||
      rawSearchActiveRef.current ||
      renderedSearchActiveRef.current ||
      searchReturnPositionRef.current !== null ||
      searchRestorePendingRef.current ||
      lastVisibleResponseRef.current <= 0
    ) {
      return;
    }
    scheduleReadPositionSave(firstVisibleResponseRef.current);
  }, [
    finishListScrollActivity,
    interruptInitialEndRestoreAtCurrentPosition,
    scheduleReadPositionSave,
    searchRestorePendingRef.current,
    firstVisibleResponseRef.current,
    initialEndRestoreRuntimeRef.current?.overlayReleased,
    postedResponseEndSessionRef.current,
    rawSearchActiveRef.current,
    renderedSearchActiveRef.current,
    initialEndRestoreRuntimeRef.current,
    genericContentEndRuntimeRef.current,
    listRef.current?.isContentEndNavigationPending,
    lastVisibleResponseRef.current,
    searchReturnPositionRef.current,
    restoreCompletedRef.current,
  ]);

  /** native末尾到達を確認した初期復元だけを、既読保存可能な状態として確定する。 */
  const completeInitialEndRestore = useCallback(
    (runtime: InitialEndRestoreRuntime) => {
      if (
        initialEndRestoreRuntimeRef.current !== runtime ||
        initialEndRestoreSequenceRef.current !== runtime.id ||
        urlRef.current !== runtime.url
      )
        return;
      if (
        !initialThreadLoadResolvedRef.current ||
        initialThreadLoadResolution?.url !== runtime.url ||
        parsedDatRef.current.length !== initialThreadLoadResolution.responseCount
      ) {
        runtime.overlayReleased = true;
        setInitialRenderReady(true);
        return;
      }
      clearTimer(initialEndRestoreTimerRef);
      initialEndRestoreRuntimeRef.current = null;
      const list = listRef.current;
      scrollOffsetRef.current = list?.getScrollAnchor()?.offset ?? scrollOffsetRef.current;
      restoreCompletedRef.current = true;
      list?.recomputeViewableItems();
      setInitialRenderReady(true);
      setInitialScrollbarPositionReady(true);
    },
    [
      initialThreadLoadResolution,
      urlRef.current,
      scrollOffsetRef.current,
      scrollOffsetRef,
      parsedDatRef.current.length,
      initialEndRestoreRuntimeRef,
      initialEndRestoreTimerRef,
      initialThreadLoadResolvedRef.current,
      restoreCompletedRef,
      initialEndRestoreSequenceRef.current,
      setInitialRenderReady,
      setInitialScrollbarPositionReady,
      listRef.current,
    ],
  );

  /** 全件確定通知がnative末尾到達より遅れた場合も、確定済み要求を取りこぼさず完了する。 */
  useLayoutEffect(() => {
    const runtime = initialEndRestoreRuntimeRef.current;
    if (
      !runtime ||
      initialThreadLoadResolution?.url !== runtime.url ||
      parsedDat.length !== initialThreadLoadResolution.responseCount
    )
      return;
    const snapshot = listRef.current?.getContentEndNavigationSnapshot();
    if (snapshot?.status !== "settled" || snapshot.requestId !== runtime.endRequestId) return;
    completeInitialEndRestore(runtime);
  }, [completeInitialEndRestore, initialEndRestoreRuntimeRef, initialThreadLoadResolution, listRef, parsedDat.length]);

  /** 末尾要求の確定・中断・停止を受け、所有者ごとのロックを必ず解放または再開可能にする。 */
  const handleContentEndStateChange = useCallback(
    (event: Extract<ResponseEndNavigationEffect, { type: "TERMINAL" }>) => {
      const { requestId } = event;
      const genericRuntime = genericContentEndRuntimeRef.current;
      const matchesGenericRequest = genericRuntime?.requestId === requestId;
      if (event.owner === "posted-response") {
        const sessionBefore = postedResponseEndSessionRef.current.session;
        const matchesPostedRequest = sessionBefore?.endRequestId === requestId;
        if (matchesPostedRequest) {
          if (event.outcome === "settled") {
            postedResponseDispatchRef.current({
              readBoundaryResponseNumber: readBoundaryResponseNumberRef.current,
              requestId,
              type: "child-settled",
            });
          } else if (event.outcome === "stalled") {
            postedResponseDispatchRef.current({ requestId, type: "child-stalled" });
          } else {
            const reason =
              event.reason === "anchor-request" || event.reason === "refresh" || event.reason === "user-drag"
                ? event.reason
                : "other";
            postedResponseDispatchRef.current({ reason, requestId, type: "child-interrupted" });
          }
          if (postedResponseEndSessionRef.current.session !== null) return;
        }
      }

      if (event.outcome !== "settled") {
        if (matchesGenericRequest) genericContentEndRuntimeRef.current = null;
        const initialRestoreRuntime = initialEndRestoreRuntimeRef.current;
        if (initialRestoreRuntime?.endRequestId === requestId) {
          interruptInitialEndRestoreAtCurrentPosition();
        }
        return;
      }
      if (matchesGenericRequest) genericContentEndRuntimeRef.current = null;
      const initialRestoreRuntime = initialEndRestoreRuntimeRef.current;
      if (initialRestoreRuntime?.endRequestId === requestId) {
        completeInitialEndRestore(initialRestoreRuntime);
        if (initialEndRestoreRuntimeRef.current === initialRestoreRuntime) return;
      } else {
        scrollOffsetRef.current = listRef.current?.getScrollAnchor()?.offset ?? scrollOffsetRef.current;
        listRef.current?.recomputeViewableItems();
      }
      handleListScrollEnd();
    },
    [
      completeInitialEndRestore,
      handleListScrollEnd,
      initialEndRestoreRuntimeRef.current,
      interruptInitialEndRestoreAtCurrentPosition,
      genericContentEndRuntimeRef,
      listRef.current?.recomputeViewableItems,
      postedResponseEndSessionRef.current.session,
      scrollOffsetRef,
      listRef.current?.getScrollAnchor,
      postedResponseDispatchRef.current,
      readBoundaryResponseNumberRef.current,
    ],
  );

  /** 子リストの末尾ターゲット世代を保持し、ref detach後の保存でも古い世代を採用しない。 */
  const handleContentEndNavigationSnapshotChange = useCallback(
    (snapshot: ThreadVirtualizedListContentEndNavigationSnapshot) => {
      contentEndNavigationSnapshotRef.current = snapshot;
      const initialRestoreRuntime = initialEndRestoreRuntimeRef.current;
      if (
        !snapshot.layoutReady ||
        initialRestoreRuntime?.endRequestId !== snapshot.requestId ||
        initialRestoreRuntime.overlayReleased
      )
        return;
      initialRestoreRuntime.overlayReleased = true;
      setInitialRenderReady(true);
    },
    [contentEndNavigationSnapshotRef, initialEndRestoreRuntimeRef, setInitialRenderReady],
  );

  /** 子リストのrefが切断される前に現在位置を採取し、慣性中でも最後の既読を保存する。 */
  const cleanupThreadRuntime = useEffectEvent(() => {
    scheduleReadPositionSave(firstVisibleResponseRef.current);
    clearTimer(pullUpSettleTimerRef);
    cancelPostedResponseGestureProtection();
    clearTimer(postRefreshTimerRef);
    clearTimer(initialEndRestoreTimerRef);
    initialEndRestoreSequenceRef.current += 1;
    initialEndRestoreRuntimeRef.current = null;
    cancelSearchRestoreCompletionTimer();
    cancelSearchRestoreKeyboardTimer();
    if (refreshLayoutFrameRef.current !== null) {
      cancelAnimationFrame(refreshLayoutFrameRef.current);
      refreshLayoutFrameRef.current = null;
    }
    flushReadPosition();
  });

  useLayoutEffect(() => () => cleanupThreadRuntime(), []);

  useEffect(() => {
    if (Platform.OS !== "android") return;

    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      if (linkActionTarget) {
        setLinkActionTarget(null);
        return true;
      }
      if (responseActionTarget) {
        setResponseActionTarget(null);
        return true;
      }
      if (popupState) {
        setPopupHistory((current) => current.slice(0, -1));
        return true;
      }
      if (composerVisible) {
        setComposerVisible(false);
        return true;
      }
      if (searchVisible) {
        traceThreadLayout("search-back-start");
        prepareSearchRestoreViewport();
        updateSearchQuery("");
        issueSearchAnchorRequest(true);
        setSearchVisible(false);
        return true;
      }
      onBack();
      return true;
    });

    return () => subscription.remove();
  }, [
    composerVisible,
    linkActionTarget,
    onBack,
    popupState,
    prepareSearchRestoreViewport,
    issueSearchAnchorRequest,
    responseActionTarget,
    searchVisible,
    updateSearchQuery,
    setSearchVisible,
    setResponseActionTarget,
    setLinkActionTarget,
    setComposerVisible,
    setPopupHistory,
  ]);

  /** 既存画面を別のスレッドへ切り替える場合に、前の表示状態と遷移予約を破棄する。 */
  const clearPreviousThreadScope = () => {
    flushReadPosition();
    listRef.current?.interruptContentEndRequest("scope-change");
    parsedDatRef.current = [];
    displayedDatRef.current = [];
    displayedDatSourceRef.current = null;
    setparsedDat([]);
    refreshGenerationRef.current += 1;
    refreshingRef.current = false;
    pullUpGestureRef.current = null;
    pullUpRevealDistanceRef.current = 0;
    initialEndRestoreSequenceRef.current += 1;
    clearTimer(initialEndRestoreTimerRef);
    initialEndRestoreRuntimeRef.current = null;
    clearTimer(pullUpSettleTimerRef);
    cancelPostedResponseGestureProtection();
    clearTimer(postRefreshTimerRef);
    if (refreshLayoutFrameRef.current !== null) {
      cancelAnimationFrame(refreshLayoutFrameRef.current);
      refreshLayoutFrameRef.current = null;
    }
    setRefreshing(false);
    searchOpenedRef.current = false;
    restoreCompletedRef.current = false;
    lastVisibleResponseRef.current = 0;
    firstVisibleResponseRef.current = null;
    postedResponseDispatchRef.current({ type: "cancelled" });
    postedResponseEndSessionRef.current = createPostedResponseEndSessionState();
    postedResponseRefreshContextRef.current = null;
    genericContentEndRuntimeRef.current = null;
    pendingLatestJumpRef.current = false;
    pendingFirstJumpRef.current = false;
    pendingResponseJumpRef.current = null;
    discardSearchReturnPosition();
    invalidateScrollbarScroll();
    setSearchVisible(false);
    rawSearchActiveRef.current = false;
    renderedSearchActiveRef.current = false;
    setQuery("");
    scrollOffsetRef.current = 0;
    readMarkerResponseNumberRef.current = null;
    readBoundaryMarkerLayoutRef.current = null;
    storedReadPositionRef.current = null;
    setStoredReadPosition(null);
    setRefreshedReadBoundaryResponseNumber(null);
    setInitialListPosition(null);
    initialThreadLoadResolvedRef.current = false;
    setInitialThreadLoadResolution(null);
    setInitialRenderReady(false);
    setInitialScrollbarPositionReady(false);
  };

  /** 初回は画面状態の初期値を使い、閲覧位置だけを読み込む。 */
  const resetThreadScope = useEffectEvent((scopeUrl: string) => {
    let cancelled = false;
    const previousScopeUrl = initialThreadScopeUrlRef.current;
    if (previousScopeUrl !== null && previousScopeUrl !== scopeUrl) clearPreviousThreadScope();

    (ephemeral ? Promise.resolve(null) : loadThreadReadPosition(scopeUrl))
      .then((position) => {
        if (!cancelled) {
          const restoredTreeMode = position?.viewMode === "tree";
          viewModeRef.current = restoredTreeMode ? "tree" : "normal";
          setTreeMode(restoredTreeMode);
          const storedPosition = { url: scopeUrl, position };
          storedReadPositionRef.current = storedPosition;
          setStoredReadPosition(storedPosition);
        }
      })
      .catch(() => {
        if (!cancelled) {
          const storedPosition = { url: scopeUrl, position: null };
          storedReadPositionRef.current = storedPosition;
          setStoredReadPosition(storedPosition);
        }
      });

    return () => {
      cancelled = true;
      refreshGenerationRef.current += 1;
      refreshingRef.current = false;
    };
  });

  /** スレッド切替時に旧スレッドの表示状態を破棄し、新しい取得だけを受け付ける。 */
  useEffect(() => resetThreadScope(url), [url]);

  /** タイトル等のメタデータだけが後から確定しても、DATを再取得せず閲覧履歴へ反映する。 */
  useEffect(() => {
    if (offline) return;
    void recordThreadHistory({
      url,
      title,
      boardUrl,
      responseCount: 0,
      openedAt: Date.now(),
    }).catch(() => undefined);
  }, [boardUrl, offline, title, url]);

  return {
    invalidateScrollbarScroll,
    cancelSearchRestoreKeyboardTimer,
    cancelSearchRestoreCompletionTimer,
    cancelSearchAnchorRequest,
    issueSearchAnchorRequest,
    discardSearchReturnPosition,
    captureCurrentSearchPosition,
    getLastBodyVisibleResponseNumber,
    prepareSearchRestoreViewport,
    updateSearchQuery,
    changeSearchRegexMode,
    applyFavoriteSearch,
    updateEdgeNavigationGesturePhase,
    clearEdgeNavigationGesturePhase,
    finishUncapturedEdgeNavigationGesture,
    threadDrawDistance,
    dismissError,
    reportError,
    dismissRefreshNotice,
    flushReadPosition,
    cancelIdleReadPositionFlush,
    updateActivityScrollbarMetrics,
    interruptInitialEndRestoreAtCurrentPosition,
    dispatchScrollGestureEvent,
    cancelActiveScrollGesture,
    observePostedResponseCount,
    cancelPostedResponseEndIntent,
    cancelPostedResponseEndIntentForSearchOpen,
    scrollToLatestResponse,
    handleViewableItemsChanged,
    handleListMomentumBegin,
    finishListScrollActivity,
    handleListScrollEnd,
    handleContentEndStateChange,
    handleContentEndNavigationSnapshotChange,
    mediaGestureTouchHandlers,
  };
}

export type ThreadScreenCore = ReturnType<typeof useThreadScreenCore>;
