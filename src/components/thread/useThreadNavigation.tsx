/** 先頭末尾移動・更新・投稿後追従を、明示した状態と操作へ接続する。 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { type NativeScrollEvent, type NativeSyntheticEvent, PanResponder, Platform, View } from "react-native";
import { Gesture } from "react-native-gesture-handler";
import { useSharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { useGestureFeedback } from "@/components/navigation/GestureFeedbackProvider";
import type { InteractionSettings, ThreadDisplayModeKey } from "@/functions/settings/interactionSettings";
import {
  advanceEdgeNavigationPath,
  createEdgeNavigationPath,
  EDGE_NAVIGATION_CORNER_VERTICAL_TOLERANCE,
  EDGE_NAVIGATION_HORIZONTAL_DISTANCE,
  getEdgeNavigationTurnPhase,
} from "@/functions/thread/edgeNavigationGesture";
import { isPostedResponseEndSessionLocked } from "@/functions/thread/postedResponseEndSession";
import {
  createPullUpRefreshGesture,
  isPullUpResponseEndGeometryUnchanged,
  observePullUpRefreshGesture,
  PULL_UP_FOOTER_EXTRA_HEIGHT,
  type PullUpRefreshRelease,
  resolveCurrentRefreshReadBoundary,
  resolvePostedResponsePullUpAction,
  resolvePullUpRefreshRelease,
  resolveRefreshReadBoundary,
  shouldEnablePullUpRefresh,
} from "@/functions/thread/pullUpRefresh";
import type { ScrollGestureFinishEffect } from "@/functions/thread/scrollGestureLifecycle";
import { traceThreadLayout } from "@/functions/thread/threadLayoutTrace";
import { shouldDeferThreadSearchNavigationUntilRelease } from "@/functions/thread/threadSearchPosition";
import { ReadBoundaryMarker } from "./ReadBoundaryMarker";
import type {
  ThreadNavigationCoreDependencies,
  ThreadNavigationLoaderDependencies,
  ThreadNavigationPresentationDependencies,
  ThreadNavigationRuntimeDependencies,
} from "./threadScreenDependencies";
import {
  clearTimer,
  EDGE_NAVIGATION_MAX_SCROLL_SPEED,
  EDGE_NAVIGATION_SCROLL_SAMPLE_MAX_AGE,
  PULL_UP_SETTLE_FALLBACK_DELAY,
  PULL_UP_SETTLE_TOLERANCE,
} from "./threadScreenTiming";

type PendingRefresh = {
  position: InteractionSettings["refreshPosition"];
  pullUpReadBoundary?: number;
  url: string;
};

type PullUpDisplayWait = {
  settlement?: Promise<boolean>;
  resume: Set<() => void>;
};

/**
 * 先頭末尾移動、引っ張り更新、投稿後追従を状態機械へ接続する。
 * @param runtime この処理が利用する画面状態と参照。
 * @param core 閲覧位置と末尾遷移の基礎操作。
 * @param loader DAT読み込み処理。
 * @param presentation 現在の表示モデル。
 * @returns 画面描画へ渡すナビゲーション操作とイベントハンドラ。
 */
export function useThreadNavigation(
  runtime: ThreadNavigationRuntimeDependencies,
  core: ThreadNavigationCoreDependencies,
  loader: ThreadNavigationLoaderDependencies,
  presentation: ThreadNavigationPresentationDependencies,
) {
  const {
    url,
    interactionSettings,
    offline,
    layoutTestRefreshDat,
    parsedDat,
    loading,
    setRefreshNotice,
    rawSearchActive,
    renderedSearchActive,
    searchVisible,
    refreshing,
    setRefreshing,
    onToggleThreadDisplay,
    storedReadPosition,
    setRefreshedReadBoundaryResponseNumber,
    initialListPosition,
    initialRenderReady,
    initialContentVisibleUrlRef,
    listRef,
    searchReturnPositionRef,
    searchRestorePendingRef,
    renderedSearchActiveRef,
    parsedDatRef,
    rawSearchActiveRef,
    urlRef,
    pendingReadPositionRef,
    scrollMotionRef,
    edgeNavigationBlockedRef,
    edgeNavigationGestureCapturedRef,
    edgeNavigationGesturePhaseRef,
    mediaEdgeNavigationTouchRef,
    edgeNavigationJumpRef,
    displayedDatSourceRef,
    pullUpGestureRef,
    pullUpRevealDistanceRef,
    pullUpSettleTimerRef,
    scrollGestureLifecycleRef,
    postRefreshTimerRef,
    refreshLayoutFrameRef,
    refreshNoticeIdRef,
    refreshGenerationRef,
    refreshingRef,
    postedResponseEndSessionRef,
    postedResponseGestureSessionIdRef,
    genericContentEndRuntimeRef,
    postedResponseDispatchRef,
    releasePullUpDisplayRef,
    finishScrollGestureRef,
    postedResponseSessionRevision,
    pendingLatestJumpRef,
    pendingLatestJumpOwnerRef,
    pendingFirstJumpRef,
    onResponseCountChange,
  } = runtime;
  const pendingRefreshRef = useRef<PendingRefresh | null>(null);
  const pullUpDisplayWaitRef = useRef<PullUpDisplayWait | null>(null);
  const nativeEdgeNavigationPath = useSharedValue(createEdgeNavigationPath(0, 0));
  const {
    cancelSearchAnchorRequest,
    discardSearchReturnPosition,
    updateEdgeNavigationGesturePhase,
    clearEdgeNavigationGesturePhase,
    flushReadPosition,
    interruptInitialEndRestoreAtCurrentPosition,
    dispatchScrollGestureEvent,
    cancelActiveScrollGesture,
    observePostedResponseCount,
    cancelPostedResponseEndIntent,
    scrollToLatestResponse,
    handleListMomentumBegin,
    finishListScrollActivity,
    handleListScrollEnd,
    getLastBodyVisibleResponseNumber,
  } = core;
  const { loadThread } = loader;
  const { applyTreeUpdate, showReadMarkerAtEnd, visibleOwnPostTargets, handleOpenOwnPosts, displayedDat } =
    presentation;
  const pullUpRefreshEnabled =
    displayedDat.length > 0 && shouldEnablePullUpRefresh(Platform.OS, offline && !layoutTestRefreshDat);
  /** 表示の切り替え前に現在の読書位置を確定する。 */
  const toggleThreadDisplay = useCallback(
    (key: ThreadDisplayModeKey) => {
      cancelPostedResponseEndIntent();
      pendingLatestJumpRef.current = false;
      interruptInitialEndRestoreAtCurrentPosition();
      listRef.current?.interruptContentEndRequest("navigation");
      flushReadPosition();
      const enabled = onToggleThreadDisplay?.(key);
      if (key === "simpleResponseDisplay" && enabled !== undefined) {
        refreshNoticeIdRef.current += 1;
        setRefreshNotice({
          id: refreshNoticeIdRef.current,
          message: enabled ? "シンプル表示をオンにしました" : "シンプル表示をオフにしました",
        });
      }
    },
    [
      cancelPostedResponseEndIntent,
      flushReadPosition,
      interruptInitialEndRestoreAtCurrentPosition,
      onToggleThreadDisplay,
      pendingLatestJumpRef,
      refreshNoticeIdRef,
      setRefreshNotice,
      listRef.current?.interruptContentEndRequest,
    ],
  );

  /** 現在の表示順の先頭レスを画面上端へ移動する。 */
  const scrollToFirstResponse = useCallback(() => {
    if (displayedDat.length === 0) return false;
    cancelPostedResponseEndIntent();
    interruptInitialEndRestoreAtCurrentPosition();
    listRef.current?.scrollToStart({ animated: false });
    return true;
  }, [
    cancelPostedResponseEndIntent,
    displayedDat.length,
    interruptInitialEndRestoreAtCurrentPosition,
    listRef.current?.scrollToStart,
  ]);

  /** 検索状態を維持し、進行中の自動追従より新しい要求として現在一覧の末尾へ移動する。 */
  const handleJumpToLatest = useCallback(() => {
    cancelActiveScrollGesture();
    interruptInitialEndRestoreAtCurrentPosition();
    pendingFirstJumpRef.current = false;
    pendingLatestJumpRef.current = false;
    const postedSession = postedResponseEndSessionRef.current.session;
    if (postedSession && postedSession.phase !== "waiting" && !searchVisible) cancelPostedResponseEndIntent();
    if (shouldDeferThreadSearchNavigationUntilRelease(rawSearchActiveRef.current, renderedSearchActiveRef.current)) {
      pendingLatestJumpRef.current = true;
      pendingLatestJumpOwnerRef.current = "latest-jump";
      discardSearchReturnPosition();
      return;
    }
    if (!searchVisible && searchRestorePendingRef.current) discardSearchReturnPosition();
    else cancelSearchAnchorRequest();
    scrollToLatestResponse();
  }, [
    cancelSearchAnchorRequest,
    cancelActiveScrollGesture,
    cancelPostedResponseEndIntent,
    discardSearchReturnPosition,
    interruptInitialEndRestoreAtCurrentPosition,
    scrollToLatestResponse,
    searchVisible,
    postedResponseEndSessionRef.current.session,
    rawSearchActiveRef.current,
    renderedSearchActiveRef.current,
    searchRestorePendingRef.current,
    pendingLatestJumpRef,
    pendingLatestJumpOwnerRef,
    pendingFirstJumpRef,
  ]);

  /** 検索状態を維持したまま、現在表示しているレス一覧の先頭へ移動する。 */
  const handleJumpToFirst = useCallback(() => {
    cancelPostedResponseEndIntent();
    pendingLatestJumpRef.current = false;
    pendingFirstJumpRef.current = false;
    if (shouldDeferThreadSearchNavigationUntilRelease(rawSearchActiveRef.current, renderedSearchActiveRef.current)) {
      pendingFirstJumpRef.current = true;
      discardSearchReturnPosition();
      return;
    }
    if (!searchVisible && searchRestorePendingRef.current) discardSearchReturnPosition();
    else cancelSearchAnchorRequest();
    scrollToFirstResponse();
  }, [
    cancelPostedResponseEndIntent,
    cancelSearchAnchorRequest,
    discardSearchReturnPosition,
    scrollToFirstResponse,
    searchVisible,
    renderedSearchActiveRef.current,
    searchRestorePendingRef.current,
    rawSearchActiveRef.current,
    pendingLatestJumpRef,
    pendingFirstJumpRef,
  ]);
  const showGestureFeedback = useGestureFeedback();
  edgeNavigationJumpRef.current = {
    up: () => {
      showGestureFeedback("up", true);
      handleJumpToLatest();
    },
    down: () => {
      showGestureFeedback("down", true);
      handleJumpToFirst();
    },
  };

  /** 更新結果の通常描画より先に末尾へ移動し、検索解除中の明示移動も通常一覧へ一度だけ適用する。 */
  useLayoutEffect(() => {
    if (postedResponseSessionRevision < 0) return;
    const pendingOwner = pendingLatestJumpOwnerRef.current;
    const searchPanelBlocksJump = searchVisible && pendingOwner !== "latest-jump";
    if (
      rawSearchActive ||
      renderedSearchActive ||
      searchPanelBlocksJump ||
      searchReturnPositionRef.current !== null ||
      searchRestorePendingRef.current ||
      refreshing
    )
      return;
    if (!pendingLatestJumpRef.current) return;
    if (isPostedResponseEndSessionLocked(postedResponseEndSessionRef.current)) {
      // 投稿セッションが同じ更新結果の末尾を所有するため、別IDのrefresh-latest要求で上書きしない。
      pendingLatestJumpRef.current = false;
      return;
    }
    const endRequestId = scrollToLatestResponse(pendingOwner);
    if (endRequestId === null) return;
    pendingLatestJumpRef.current = false;
  }, [
    postedResponseSessionRevision,
    rawSearchActive,
    refreshing,
    scrollToLatestResponse,
    renderedSearchActive,
    searchVisible,
    searchRestorePendingRef.current,
    searchReturnPositionRef.current,
    pendingLatestJumpOwnerRef.current,
    postedResponseEndSessionRef.current,
    pendingLatestJumpRef,
  ]);

  useEffect(() => {
    if (!pendingFirstJumpRef.current || rawSearchActive || renderedSearchActive || refreshing) return;
    const animationFrame = requestAnimationFrame(() => {
      if (scrollToFirstResponse()) pendingFirstJumpRef.current = false;
    });
    return () => cancelAnimationFrame(animationFrame);
  }, [
    rawSearchActive,
    refreshing,
    scrollToFirstResponse,
    renderedSearchActive,
    pendingFirstJumpRef.current,
    pendingFirstJumpRef,
  ]);

  /**
   * 右への第一軌道で一覧の操作として取得し、ネイティブ縦スクロールへ途中で奪われるのを防ぐ。
   * 一度上下が成立した後は小さな戻りで解除せず、指を止めた際の方向表示と実行先を安定させる。
   */
  const edgeNavigationPanResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponderCapture: (_event, gestureState) => {
          if (!interactionSettings.edgeNavigationGestureEnabled || gestureState.numberActiveTouches !== 1) {
            clearEdgeNavigationGesturePhase();
            return false;
          }
          if (mediaEdgeNavigationTouchRef.current) return false;
          if (gestureState.dx < EDGE_NAVIGATION_HORIZONTAL_DISTANCE) return false;
          if (Math.abs(gestureState.dy) > EDGE_NAVIGATION_CORNER_VERTICAL_TOLERANCE) return false;
          const motion = scrollMotionRef.current;
          edgeNavigationBlockedRef.current =
            Date.now() - motion.measuredAt <= EDGE_NAVIGATION_SCROLL_SAMPLE_MAX_AGE &&
            motion.speed > EDGE_NAVIGATION_MAX_SCROLL_SPEED;
          if (edgeNavigationBlockedRef.current) {
            clearEdgeNavigationGesturePhase();
            return false;
          }
          // 第一軌道は内部だけで追跡し、上下の曲げが成立するまで方向表示を出さない。
          edgeNavigationGesturePhaseRef.current = "right";
          edgeNavigationGestureCapturedRef.current = true;
          return true;
        },
        onPanResponderMove: (_event, gestureState) => {
          const currentPhase = edgeNavigationGesturePhaseRef.current;
          const nextTurnPhase = getEdgeNavigationTurnPhase(
            gestureState.dx,
            gestureState.dy,
            interactionSettings.edgeNavigationGestureDistance,
            currentPhase === "right" || currentPhase === "up" || currentPhase === "down",
          );
          // 反対方向が同じ成立距離を超えた場合だけ切り替え、小さな指ぶれでは現在方向を保持する。
          if (nextTurnPhase && nextTurnPhase !== currentPhase) updateEdgeNavigationGesturePhase(nextTurnPhase);
          else if (currentPhase === "right" && gestureState.dx < 0) edgeNavigationGesturePhaseRef.current = "left";
        },
        onPanResponderRelease: () => {
          const completedPhase = edgeNavigationGesturePhaseRef.current;
          edgeNavigationGestureCapturedRef.current = false;
          clearEdgeNavigationGesturePhase();
          if (completedPhase === "up" || completedPhase === "down") edgeNavigationJumpRef.current[completedPhase]();
        },
        onPanResponderTerminate: () => {
          edgeNavigationGestureCapturedRef.current = false;
          clearEdgeNavigationGesturePhase();
        },
        // 終端イベントを取りこぼしても、次のリンクやModal操作へタッチ所有権を返せるようにする。
        onPanResponderTerminationRequest: () => true,
      }),
    [
      clearEdgeNavigationGesturePhase,
      edgeNavigationJumpRef,
      interactionSettings.edgeNavigationGestureDistance,
      interactionSettings.edgeNavigationGestureEnabled,
      updateEdgeNavigationGesturePhase,
      edgeNavigationGesturePhaseRef,
      mediaEdgeNavigationTouchRef,
      scrollMotionRef,
      edgeNavigationGestureCapturedRef,
      edgeNavigationBlockedRef,
    ],
  );

  /** UIスレッドで確定した軌道を、JS復帰後も失わず同じ移動処理へ渡す。 */
  const finishNativeEdgeNavigationGesture = useCallback(
    (phase: number) => {
      edgeNavigationGestureCapturedRef.current = false;
      clearEdgeNavigationGesturePhase();
      if (mediaEdgeNavigationTouchRef.current) return;
      if (phase === 2) edgeNavigationJumpRef.current.up();
      else if (phase === 3) edgeNavigationJumpRef.current.down();
    },
    [
      clearEdgeNavigationGesturePhase,
      edgeNavigationGestureCapturedRef,
      edgeNavigationJumpRef,
      mediaEdgeNavigationTouchRef,
    ],
  );

  const showNativeEdgeNavigationPhase = useCallback(
    (phase: "up" | "down") => {
      edgeNavigationGestureCapturedRef.current = true;
      updateEdgeNavigationGesturePhase(phase);
    },
    [edgeNavigationGestureCapturedRef, updateEdgeNavigationGesturePhase],
  );

  /** 確定した開始・終了座標とタッチ列から、縦ドラッグ後や速い右折もUIスレッドで認識する。 */
  const edgeNavigationGesture = useMemo(
    () =>
      Gesture.Pan()
        .enabled(Platform.OS !== "web" && interactionSettings.edgeNavigationGestureEnabled)
        .maxPointers(1)
        .activeOffsetX(EDGE_NAVIGATION_HORIZONTAL_DISTANCE)
        .shouldCancelWhenOutside(false)
        .onBegin((event) => {
          nativeEdgeNavigationPath.set(createEdgeNavigationPath(event.absoluteX, event.absoluteY));
        })
        .onStart((event) => {
          const previous = nativeEdgeNavigationPath.get();
          if (previous.phase !== "seeking") return;
          nativeEdgeNavigationPath.set(
            advanceEdgeNavigationPath(
              previous,
              event.absoluteX,
              event.absoluteY,
              interactionSettings.edgeNavigationGestureDistance,
            ),
          );
        })
        .onTouchesMove((event, stateManager) => {
          const touch = event.allTouches[0];
          if (event.numberOfTouches !== 1 || !touch) return stateManager.fail();
          const previous = nativeEdgeNavigationPath.get();
          const next = advanceEdgeNavigationPath(
            previous,
            touch.absoluteX,
            touch.absoluteY,
            interactionSettings.edgeNavigationGestureDistance,
          );
          if (next === previous) return;
          nativeEdgeNavigationPath.set(next);
          if (previous.phase === "seeking" && next.phase === "right") stateManager.activate();
          if ((next.phase === "up" || next.phase === "down") && next.phase !== previous.phase)
            scheduleOnRN(showNativeEdgeNavigationPhase, next.phase);
        })
        .onFinalize((event, success) => {
          // Webでも無効なPanに終了通知が届く。進行中のPanResponderの方向を消さない。
          if (Platform.OS === "web") return;
          const previous = nativeEdgeNavigationPath.get();
          const { phase } = success
            ? advanceEdgeNavigationPath(
                previous,
                event.absoluteX,
                event.absoluteY,
                interactionSettings.edgeNavigationGestureDistance,
              )
            : previous;
          nativeEdgeNavigationPath.set(createEdgeNavigationPath(0, 0));
          const completedPhase = success ? (phase === "up" ? 2 : phase === "down" ? 3 : 0) : 0;
          scheduleOnRN(finishNativeEdgeNavigationGesture, completedPhase);
        }),
    [
      finishNativeEdgeNavigationGesture,
      interactionSettings.edgeNavigationGestureDistance,
      interactionSettings.edgeNavigationGestureEnabled,
      nativeEdgeNavigationPath,
      showNativeEdgeNavigationPhase,
    ],
  );

  /** 更新後のレイアウトに合わせて可視範囲を再計算する。 */
  const settleRefreshLayout = useCallback(() => {
    if (refreshLayoutFrameRef.current !== null) cancelAnimationFrame(refreshLayoutFrameRef.current);
    refreshLayoutFrameRef.current = requestAnimationFrame(() => {
      refreshLayoutFrameRef.current = null;
      listRef.current?.recomputeViewableItems();
    });
  }, [listRef, refreshLayoutFrameRef]);

  /** 同じ引っ張り操作の収納が終わったら、公開待ちの取得を再開する。 */
  const releasePullUpDisplay = useCallback((wait = pullUpDisplayWaitRef.current) => {
    if (!wait || pullUpDisplayWaitRef.current !== wait) return;
    pullUpDisplayWaitRef.current = null;
    for (const resume of wait.resume) resume();
  }, []);

  releasePullUpDisplayRef.current = releasePullUpDisplay;
  useLayoutEffect(() => () => releasePullUpDisplay(), [releasePullUpDisplay]);

  /** 取得が先に終わっても、引っ張り領域を表示している間はレスの差し替えを遅らせる。 */
  const waitForPullUpDisplay = useCallback(
    (signal: AbortSignal) => {
      if (signal.aborted) return;
      const waiting = pullUpDisplayWaitRef.current;
      const footerVisible =
        pullUpGestureRef.current !== null &&
        postedResponseGestureSessionIdRef.current === null &&
        pullUpRevealDistanceRef.current > PULL_UP_SETTLE_TOLERANCE;
      if (!waiting?.settlement && !footerVisible) return;
      pullUpDisplayWaitRef.current ??= { resume: new Set() };
      const wait = pullUpDisplayWaitRef.current;
      return new Promise<void>((resolve) => {
        const resume = () => {
          wait.resume.delete(resume);
          signal.removeEventListener("abort", resume);
          resolve();
        };
        wait.resume.add(resume);
        signal.addEventListener("abort", resume, { once: true });
      });
    },
    [postedResponseGestureSessionIdRef, pullUpGestureRef, pullUpRevealDistanceRef],
  );

  /**
   * 表示中レスを保持したままキャッシュ以降の差分を取得し、設定された更新後位置を適用する。
   * @param position 更新後に現在位置を保つか、末尾へ移動するか。
   * @param pullUpReadBoundary 引っ張り開始時の最終レス番号。指定時は更新後もこの境界を維持する。
   * @param automatic 自動更新では進行中の取得を優先し、新着なしの通知を出さない。
   */
  const refreshResponses = useCallback(
    async (position: InteractionSettings["refreshPosition"], pullUpReadBoundary?: number, automatic = false) => {
      if ((offline && !layoutTestRefreshDat) || (automatic && refreshingRef.current)) return;
      interruptInitialEndRestoreAtCurrentPosition();
      postedResponseDispatchRef.current({ paused: true, type: "refresh-pause-changed" });
      cancelActiveScrollGesture();
      listRef.current?.interruptContentEndRequest("refresh");
      const refreshGeneration = ++refreshGenerationRef.current;
      const refreshUrl = urlRef.current;
      const pendingRefresh = { position, pullUpReadBoundary, url: refreshUrl };
      pendingRefreshRef.current = pendingRefresh;
      clearTimer(postRefreshTimerRef);
      if (refreshLayoutFrameRef.current !== null) {
        cancelAnimationFrame(refreshLayoutFrameRef.current);
        refreshLayoutFrameRef.current = null;
      }
      const preserveVisiblePosts = displayedDatSourceRef.current?.url === urlRef.current;
      const responseCountBeforeRefresh = preserveVisiblePosts ? parsedDatRef.current.length : 0;
      const searchReturnPosition = searchReturnPositionRef.current;
      const normalLastBodyVisibleResponseNumber =
        searchReturnPosition?.url === urlRef.current
          ? searchReturnPosition.lastBodyVisibleResponseNumber
          : getLastBodyVisibleResponseNumber();
      const fallbackReadBoundary = Math.min(
        responseCountBeforeRefresh,
        Math.max(
          pendingReadPositionRef.current?.position.responseNumber ?? 0,
          storedReadPosition?.position?.responseNumber ?? 0,
        ),
      );
      const readBoundaryResponseNumber = resolveCurrentRefreshReadBoundary(
        responseCountBeforeRefresh,
        normalLastBodyVisibleResponseNumber,
        fallbackReadBoundary,
      );
      pendingFirstJumpRef.current = false;
      pendingLatestJumpRef.current = position === "latest";
      if (position === "latest") pendingLatestJumpOwnerRef.current = "refresh-latest";
      setRefreshNotice(null);
      refreshingRef.current = true;
      setRefreshing(true);
      let responseCountResolved = false;
      try {
        await loadThread({
          preserveVisiblePosts,
          waitForResponseDisplay: waitForPullUpDisplay,
          onResponseCountResolved: (responseCountAfterRefresh) => {
            if (refreshGenerationRef.current !== refreshGeneration || urlRef.current !== refreshUrl) return;
            responseCountResolved = true;
            applyTreeUpdate(responseCountBeforeRefresh, responseCountAfterRefresh);
            const responseCountUnchanged = responseCountAfterRefresh === responseCountBeforeRefresh;
            const followsLatest =
              pendingRefresh.position === "latest" &&
              pendingLatestJumpRef.current &&
              pendingLatestJumpOwnerRef.current === "refresh-latest";
            const nextReadBoundary = resolveRefreshReadBoundary(
              followsLatest ? "latest" : "stay",
              responseCountBeforeRefresh,
              responseCountAfterRefresh,
              readBoundaryResponseNumber,
              pendingRefresh.pullUpReadBoundary,
            );
            // 新着と既読線を反映する直前に、更新中に利用者が移動した場合も現在の画面下端を採る。
            if (preserveVisiblePosts) listRef.current?.preserveViewportEndOnRefresh();
            if (nextReadBoundary > 0) setRefreshedReadBoundaryResponseNumber(nextReadBoundary);
            onResponseCountChange(refreshUrl, responseCountAfterRefresh);
            if (responseCountUnchanged && !automatic) {
              refreshNoticeIdRef.current += 1;
              setRefreshNotice({ id: refreshNoticeIdRef.current, message: "新着レスはありません" });
              return;
            }
          },
        });
      } finally {
        if (pendingRefreshRef.current === pendingRefresh) pendingRefreshRef.current = null;
        if (refreshGenerationRef.current === refreshGeneration && urlRef.current === refreshUrl) {
          // 取得失敗でもローダーは保存済みのレス件数を返すため、成功時の通知で判定する。
          if (!responseCountResolved) {
            if (pendingLatestJumpOwnerRef.current === "refresh-latest") pendingLatestJumpRef.current = false;
          }
          refreshingRef.current = false;
          setRefreshing(false);
          settleRefreshLayout();
        }
      }
    },
    [
      cancelActiveScrollGesture,
      interruptInitialEndRestoreAtCurrentPosition,
      loadThread,
      offline,
      layoutTestRefreshDat,
      settleRefreshLayout,
      waitForPullUpDisplay,
      storedReadPosition,
      displayedDatSourceRef.current?.url,
      setRefreshedReadBoundaryResponseNumber,
      parsedDatRef.current.length,
      setRefreshNotice,
      searchReturnPositionRef.current,
      postedResponseDispatchRef.current,
      listRef,
      refreshingRef,
      urlRef.current,
      pendingReadPositionRef.current?.position.responseNumber,
      refreshNoticeIdRef.current,
      postRefreshTimerRef,
      refreshLayoutFrameRef.current,
      refreshNoticeIdRef,
      setRefreshing,
      pendingLatestJumpOwnerRef,
      refreshLayoutFrameRef,
      pendingLatestJumpRef,
      refreshGenerationRef,
      pendingFirstJumpRef,
      getLastBodyVisibleResponseNumber,
      applyTreeUpdate,
      onResponseCountChange,
    ],
  );

  /** 更新データのcommit後に投稿末尾追従を再開し、旧モデル末尾での早期settleを防ぐ。 */
  useLayoutEffect(() => {
    if (refreshing || !postedResponseEndSessionRef.current.refreshPaused) return;
    observePostedResponseCount(parsedDat.length);
    postedResponseDispatchRef.current({ paused: false, type: "refresh-pause-changed" });
  }, [
    observePostedResponseCount,
    parsedDat.length,
    refreshing,
    postedResponseEndSessionRef.current.refreshPaused,
    postedResponseDispatchRef.current,
  ]);

  /** 引き出した更新領域を通常末尾へ戻し、ネイティブ側が残した場合だけ後から補正する。 */
  const settlePullUpFooter = useCallback(
    (baselineOffset: number) => {
      clearTimer(pullUpSettleTimerRef);
      if (pullUpRevealDistanceRef.current <= PULL_UP_SETTLE_TOLERANCE) return;
      listRef.current?.scrollToOffset({ offset: baselineOffset, animated: false });
      const settledEnd = listRef.current?.getResponseEndSnapshot() ?? null;
      const settledRequestId = listRef.current?.getContentEndNavigationSnapshot().requestId ?? null;
      pullUpSettleTimerRef.current = setTimeout(() => {
        pullUpSettleTimerRef.current = null;
        const currentList = listRef.current;
        const currentEnd = currentList?.getResponseEndSnapshot();
        // 既読線の反映でモデルが作り直されても、同じ実測末尾に残った余白は収納できる。
        if (
          !currentList ||
          !currentEnd ||
          !isPullUpResponseEndGeometryUnchanged(settledEnd, currentEnd) ||
          currentList.getContentEndNavigationSnapshot().requestId !== settledRequestId
        )
          return;
        const currentRevealDistance = Math.max(0, scrollMotionRef.current.offset - currentEnd.offset);
        pullUpRevealDistanceRef.current = currentRevealDistance;
        if (currentRevealDistance <= PULL_UP_SETTLE_TOLERANCE) return;
        currentList.scrollToOffset({ offset: currentEnd.offset, animated: false });
      }, PULL_UP_SETTLE_FALLBACK_DELAY);
    },
    [
      pullUpSettleTimerRef,
      scrollMotionRef.current.offset,
      pullUpRevealDistanceRef.current,
      pullUpRevealDistanceRef,
      listRef.current,
    ],
  );

  /**
   * 離指時も投稿後の取得や末尾追従が続いていれば、通常の更新を抑止して投稿側の末尾処理を適用する。
   * @returns 通常の引っ張り終了処理を行わずに処理した場合はtrue。
   */
  const settlePostedResponseEndGesture = useCallback(() => {
    const gestureSessionId = postedResponseGestureSessionIdRef.current;
    if (gestureSessionId === null) return false;

    const { searchPaused, session: currentSession } = postedResponseEndSessionRef.current;
    const matchesCurrentSession = currentSession?.id === gestureSessionId;
    const action = resolvePostedResponsePullUpAction({
      currentPhase: matchesCurrentSession ? currentSession.phase : null,
      retryActive: matchesCurrentSession ? currentSession.postRefreshActive : false,
      startedWithIntent: !searchPaused,
    });
    if (matchesCurrentSession) postedResponseDispatchRef.current({ type: "gesture-released" });
    if (action === "allow") {
      postedResponseGestureSessionIdRef.current = null;
      return false;
    }

    pullUpGestureRef.current = null;
    pullUpRevealDistanceRef.current = 0;
    finishListScrollActivity();

    if (action !== "resume-end" && genericContentEndRuntimeRef.current?.owner !== "pull-up-recovery") {
      scrollToLatestResponse("pull-up-recovery");
    }
    postedResponseGestureSessionIdRef.current = null;
    return true;
  }, [
    finishListScrollActivity,
    scrollToLatestResponse,
    postedResponseGestureSessionIdRef,
    pullUpGestureRef,
    pullUpRevealDistanceRef,
    postedResponseEndSessionRef,
    postedResponseDispatchRef.current,
    genericContentEndRuntimeRef.current?.owner,
  ]);

  /** 指を離した位置または慣性終了位置を、同じドラッグの実測末尾と照合する。 */
  const getPullUpReleaseAtOffset = useCallback(
    (contentOffsetY: number, snapshot = listRef.current?.getResponseEndSnapshot() ?? null) =>
      resolvePullUpRefreshRelease(
        pullUpGestureRef.current ?? createPullUpRefreshGesture(contentOffsetY),
        snapshot,
        contentOffsetY,
        interactionSettings.pullUpRefreshDistance,
      ),
    [interactionSettings.pullUpRefreshDistance, listRef, pullUpGestureRef],
  );

  /** 確定した引っ張り操作を適用し、必要に応じて更新や末尾回復を行う。 */
  const finishPullUpScrollRelease = useCallback(
    (contentOffsetY: number, confirmedRelease?: PullUpRefreshRelease, cancelled = false) => {
      const currentSnapshot = confirmedRelease ? null : (listRef.current?.getResponseEndSnapshot() ?? null);
      const release = confirmedRelease ?? getPullUpReleaseAtOffset(contentOffsetY, currentSnapshot);
      const { baselineOffset, revealDistance } = release;
      const outcome = cancelled ? "settle" : release.outcome;
      traceThreadLayout("pull-up-release", {
        contentOffsetY,
        baselineOffset,
        revealDistance,
        refresh: outcome === "refresh",
        recover: outcome === "recover",
        ready: confirmedRelease !== undefined || (currentSnapshot?.ready ?? false),
        startOffset: pullUpGestureRef.current?.startOffset ?? -1,
      });
      pullUpRevealDistanceRef.current = revealDistance;
      pullUpGestureRef.current = null;
      const pendingRefresh = pendingRefreshRef.current;
      const shouldWaitForFooter = pendingRefresh !== null && revealDistance > PULL_UP_SETTLE_TOLERANCE;
      if (outcome === "refresh" || shouldWaitForFooter) {
        handleListScrollEnd();
        const list = listRef.current;
        if (!list) {
          releasePullUpDisplay();
          return;
        }
        const refreshGeneration = refreshGenerationRef.current;
        const pullUpReadBoundary = parsedDatRef.current.length;
        pullUpDisplayWaitRef.current ??= { resume: new Set() };
        const wait = pullUpDisplayWaitRef.current;
        const settlement = list.settlePullUpRefresh();
        wait.settlement = settlement;
        // 旧一覧での収納をnativeで確認する。同時に取得中なら、その結果に引っ張った時点の境界を適用する。
        void settlement.then((settled) => {
          traceThreadLayout("pull-up-footer-settled", { settled, refreshGeneration });
          if (pullUpDisplayWaitRef.current !== wait || wait.settlement !== settlement) return;
          if (settled && outcome === "refresh" && refreshGenerationRef.current === refreshGeneration) {
            const activeRefresh = pendingRefreshRef.current;
            if (activeRefresh && activeRefresh.url === urlRef.current) {
              activeRefresh.pullUpReadBoundary = pullUpReadBoundary;
              activeRefresh.position = interactionSettings.refreshPosition;
              pendingLatestJumpRef.current = activeRefresh.position === "latest";
              if (pendingLatestJumpRef.current) pendingLatestJumpOwnerRef.current = "refresh-latest";
            } else {
              void refreshResponses(interactionSettings.refreshPosition, pullUpReadBoundary);
            }
          }
          // 収納中に新しいドラッグが始まったら、次の離指が公開を引き継ぐ。
          if (!settled && pullUpGestureRef.current && pullUpRevealDistanceRef.current > PULL_UP_SETTLE_TOLERANCE) {
            wait.settlement = undefined;
            return;
          }
          releasePullUpDisplay(wait);
        });
      } else if (outcome === "recover") {
        releasePullUpDisplay();
        // 引き量を確定できなかった場合は、現行モデルの実末尾へ戻す。
        pullUpRevealDistanceRef.current = 0;
        finishListScrollActivity();
        scrollToLatestResponse("pull-up-recovery");
      } else {
        releasePullUpDisplay();
        handleListScrollEnd();
        settlePullUpFooter(baselineOffset);
      }
    },
    [
      finishListScrollActivity,
      handleListScrollEnd,
      interactionSettings.refreshPosition,
      getPullUpReleaseAtOffset,
      refreshResponses,
      releasePullUpDisplay,
      refreshGenerationRef,
      pendingLatestJumpRef,
      pendingLatestJumpOwnerRef,
      urlRef,
      scrollToLatestResponse,
      settlePullUpFooter,
      pullUpGestureRef.current,
      pullUpGestureRef,
      pullUpRevealDistanceRef,
      parsedDatRef.current.length,
      listRef,
    ],
  );

  /** 指の解放または慣性終了を受け、投稿追従と引っ張り更新を確定する。 */
  const finishScrollGesture = useCallback(
    ({ cancelled, offset, pullUpEnabled, pullUpRelease, postedSessionId }: ScrollGestureFinishEffect) => {
      listRef.current?.finishUserScroll();
      if (postedSessionId !== null && settlePostedResponseEndGesture()) {
        releasePullUpDisplay();
        return;
      }
      if (pullUpEnabled) finishPullUpScrollRelease(offset, pullUpRelease, cancelled);
      else handleListScrollEnd();
    },
    [
      finishPullUpScrollRelease,
      handleListScrollEnd,
      releasePullUpDisplay,
      settlePostedResponseEndGesture,
      listRef.current?.finishUserScroll,
    ],
  );
  finishScrollGestureRef.current = finishScrollGesture;

  /** 投稿後の取得中も引き量を記録し、離指時の投稿状態に基づいて更新可否を確定できるようにする。 */
  const beginThreadScrollGesture = useCallback(
    (pullUpEnabled: boolean, contentOffsetY: number) => {
      // 取得中でも、新しい手動スクロールが始まれば更新後に予約した末尾移動を取り消す。
      if (pendingLatestJumpOwnerRef.current === "refresh-latest") pendingLatestJumpRef.current = false;
      const { searchPaused, session } = postedResponseEndSessionRef.current;
      // 検索中に保留した通常一覧の末尾追従へ、検索結果のドラッグを渡さない。
      const postedSession = searchPaused && !session?.postRefreshActive ? null : session;
      postedResponseGestureSessionIdRef.current = postedSession?.id ?? null;
      if (postedSession) {
        postedResponseDispatchRef.current({ type: "gesture-started" });
      }
      dispatchScrollGestureEvent({
        offset: contentOffsetY,
        postedSessionId: postedSession?.id ?? null,
        pullUpEnabled,
        type: "BEGIN",
      });
      pullUpGestureRef.current = pullUpEnabled ? createPullUpRefreshGesture(contentOffsetY) : null;
      handleListMomentumBegin();
      clearTimer(pullUpSettleTimerRef);
      if (refreshLayoutFrameRef.current !== null) {
        cancelAnimationFrame(refreshLayoutFrameRef.current);
        refreshLayoutFrameRef.current = null;
      }
      return pullUpEnabled;
    },
    [
      dispatchScrollGestureEvent,
      handleListMomentumBegin,
      pendingLatestJumpOwnerRef,
      pendingLatestJumpRef,
      pullUpGestureRef,
      pullUpSettleTimerRef,
      refreshLayoutFrameRef,
      postedResponseGestureSessionIdRef,
      postedResponseEndSessionRef,
      postedResponseDispatchRef.current,
    ],
  );

  /** native drag開始位置から、同じ操作中の実測済みレス末尾通過を追跡する。 */
  const handleThreadScrollBegin = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const contentOffsetY = event.nativeEvent.contentOffset.y;
      if (!beginThreadScrollGesture(pullUpRefreshEnabled, contentOffsetY)) return;
      const gesture = pullUpGestureRef.current;
      if (!gesture) return;
      const responseEndSnapshot = listRef.current?.getResponseEndSnapshot() ?? null;
      pullUpGestureRef.current = observePullUpRefreshGesture(gesture, responseEndSnapshot, contentOffsetY);
    },
    [
      beginThreadScrollGesture,
      pullUpRefreshEnabled,
      pullUpGestureRef.current,
      pullUpGestureRef,
      listRef.current?.getResponseEndSnapshot,
    ],
  );

  /** react-native-webがdrag/momentum callbackを合成しないwheel操作を、同じ静止判定へ接続する。 */
  const handleWebThreadScroll = useCallback(() => {
    if (!scrollGestureLifecycleRef.current.active) {
      beginThreadScrollGesture(false, scrollMotionRef.current.offset);
      dispatchScrollGestureEvent({ offset: scrollMotionRef.current.offset, type: "DRAG_END" });
    }
  }, [
    beginThreadScrollGesture,
    dispatchScrollGestureEvent,
    scrollMotionRef.current.offset,
    scrollGestureLifecycleRef.current.active,
  ]);

  /** 慣性を指で止めた瞬間に、前の解放から残る停止判定を取り消す。 */
  const handleThreadScrollTouchStart = useCallback(() => {
    dispatchScrollGestureEvent({ type: "TOUCH_START" });
  }, [dispatchScrollGestureEvent]);

  /** nativeのdrag終了通知が欠けても、最後の指が離れたら同じ静止判定へ接続する。 */
  const handleThreadScrollTouchRelease = useCallback(() => {
    traceThreadLayout("scroll-touch-release", { active: scrollGestureLifecycleRef.current.active });
    dispatchScrollGestureEvent({ type: "TOUCH_RELEASE" });
  }, [dispatchScrollGestureEvent, scrollGestureLifecycleRef]);

  /** 取り消された指操作の更新を破棄し、スクロール位置とフッターを収める。 */
  const handleThreadScrollTouchCancel = useCallback(() => {
    dispatchScrollGestureEvent({ type: "TOUCH_CANCEL" });
  }, [dispatchScrollGestureEvent]);

  /** 離した時点で成立した更新を先に確定し、それ以外は慣性が止まるまで待つ。 */
  const handleThreadScrollEnd = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const contentOffsetY = event.nativeEvent.contentOffset.y;
      const gesture = scrollGestureLifecycleRef.current;
      const pullUpRelease =
        gesture.active && gesture.pullUpEnabled && pullUpGestureRef.current
          ? getPullUpReleaseAtOffset(contentOffsetY)
          : undefined;
      dispatchScrollGestureEvent({ offset: contentOffsetY, pullUpRelease, type: "DRAG_END" });
    },
    [dispatchScrollGestureEvent, getPullUpReleaseAtOffset, pullUpGestureRef, scrollGestureLifecycleRef],
  );

  /** 実慣性の開始を受け、以降は各scroll通知からの静止時間で終了欠落を補う。 */
  const handleThreadMomentumBegin = useCallback(() => {
    dispatchScrollGestureEvent({ type: "MOMENTUM_BEGIN" });
    handleListMomentumBegin();
  }, [dispatchScrollGestureEvent, handleListMomentumBegin]);

  /** 慣性終了時に同じ世代を一度だけ確定し、更新・末尾回復・位置保存へ振り分ける。 */
  const handleThreadMomentumEnd = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const previousState = scrollGestureLifecycleRef.current;
      if (previousState.touchActive) return;
      dispatchScrollGestureEvent({ offset: event.nativeEvent.contentOffset.y, type: "MOMENTUM_END" });
      if (previousState.active && previousState.releasePending) return;
      if (previousState.active) return;
      listRef.current?.finishUserScroll();
      handleListScrollEnd();
    },
    [
      dispatchScrollGestureEvent,
      handleListScrollEnd,
      listRef.current?.finishUserScroll,
      scrollGestureLifecycleRef.current,
    ],
  );

  // 検索中もタッチ前から同じ可動域を確保し、ドラッグ途中のフッター再計測を避ける。
  const pullUpGestureSpacer = useMemo(
    () =>
      pullUpRefreshEnabled ? (
        <View style={{ height: interactionSettings.pullUpRefreshDistance + PULL_UP_FOOTER_EXTRA_HEIGHT }} />
      ) : null,
    [interactionSettings.pullUpRefreshDistance, pullUpRefreshEnabled],
  );
  const listFooter = useMemo(
    () => (
      <>
        {showReadMarkerAtEnd && displayedDat.length === 0 ? (
          <ReadBoundaryMarker ownPostCount={visibleOwnPostTargets.length} onPress={handleOpenOwnPosts} />
        ) : null}
        {pullUpGestureSpacer}
      </>
    ),
    [displayedDat.length, handleOpenOwnPosts, pullUpGestureSpacer, showReadMarkerAtEnd, visibleOwnPostTargets.length],
  );
  // 先行レスがすべてNGで非表示の場合も、表示できるレスか取得完了を待つ。
  const showInitialRenderOverlay =
    (loading && displayedDat.length === 0) ||
    (parsedDat.length > 0 && (initialListPosition?.url !== url || (displayedDat.length > 0 && !initialRenderReady)));

  useEffect(() => {
    if (showInitialRenderOverlay || parsedDat.length === 0) return;
    if (displayedDat.length > 0) initialContentVisibleUrlRef.current = url;
    traceThreadLayout("initial-overlay-hidden", {
      displayedResponseCount: displayedDat.length,
      responseCount: parsedDat.length,
    });
  }, [displayedDat.length, initialContentVisibleUrlRef, parsedDat.length, showInitialRenderOverlay, url]);

  return {
    toggleThreadDisplay,
    handleJumpToFirst,
    handleJumpToLatest,
    edgeNavigationPanResponder,
    edgeNavigationGesture,
    refreshResponses,
    handleThreadScrollBegin,
    handleWebThreadScroll,
    handleThreadScrollEnd,
    handleThreadScrollTouchStart,
    handleThreadScrollTouchRelease,
    handleThreadScrollTouchCancel,
    handleThreadMomentumBegin,
    handleThreadMomentumEnd,
    listFooter,
    showInitialRenderOverlay,
  };
}
