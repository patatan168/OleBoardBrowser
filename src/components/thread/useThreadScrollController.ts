/** 初期表示の確定と、スクロール・保存位置復元を制御する。 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import {
  Dimensions,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  PixelRatio,
  Platform,
} from "react-native";
import { shouldRevealInitialScrollbar } from "@/functions/thread/initialScrollbarVisibility";
import {
  getPullUpScrollMetrics,
  observePullUpRefreshGesture,
  PULL_UP_RESPONSE_END_TOLERANCE,
} from "@/functions/thread/pullUpRefresh";
import { traceThreadLayout } from "@/functions/thread/threadLayoutTrace";
import {
  resolveInitialReadLogicalOffset,
  resolveThreadReadRestoreIndex,
  resolveThreadReadRestoreTarget,
} from "@/functions/thread/threadReadPosition";
import {
  type InitialEndRestoreRuntime,
  type InitialListPosition,
  resolveCurrentInitialListPosition,
} from "./threadReadRestore";
import {
  clearTimer,
  EDGE_NAVIGATION_SCROLL_SAMPLE_MAX_AGE,
  INITIAL_END_RESTORE_FALLBACK_DELAY,
} from "./threadScreenTiming";
import { rememberThreadViewportWidth } from "./threadViewportMeasurementCache";
import type { ThreadPresentation } from "./useThreadPresentation";
import type { ThreadScreenCore } from "./useThreadScreenCore";
import type { ThreadScreenRuntime } from "./useThreadScreenRuntime";

/** スクロール制御が利用するruntimeの依存だけを公開する。 */
type ScrollRuntimeDependencies = Pick<
  ThreadScreenRuntime,
  | "url"
  | "initialCacheAbsent"
  | "initialResponseNumber"
  | "interactionSettings"
  | "parsedDat"
  | "setPopupHistory"
  | "setSearchRestoreViewportReady"
  | "rawSearchActive"
  | "renderedSearchActive"
  | "searchVisible"
  | "setSearchVisible"
  | "refreshing"
  | "viewportWidth"
  | "setViewportWidth"
  | "setViewportHeight"
  | "setViewportLayoutObserved"
  | "storedReadPosition"
  | "initialListPosition"
  | "setInitialListPosition"
  | "initialThreadLoadResolution"
  | "initialRenderReady"
  | "setInitialRenderReady"
  | "initialScrollbarPositionReady"
  | "setInitialScrollbarPositionReady"
  | "initialRenderOverlayRef"
  | "listRef"
  | "searchOpenedRef"
  | "searchReturnPositionRef"
  | "searchRestorePendingRef"
  | "renderedSearchActiveRef"
  | "parsedDatRef"
  | "displayedDatRef"
  | "rawSearchActiveRef"
  | "urlRef"
  | "restoreCompletedRef"
  | "initialThreadLoadResolvedRef"
  | "initialThreadScopeUrlRef"
  | "initialEndRestoreRuntimeRef"
  | "initialEndRestoreSequenceRef"
  | "initialEndRestoreTimerRef"
  | "scrollOffsetRef"
  | "scrollMotionRef"
  | "scrollbarSettleTokenRef"
  | "activeScrollbarTargetRef"
  | "pendingScrollbarTargetRef"
  | "listContentHeightRef"
  | "scrollbarContentHeightRef"
  | "listViewportHeightRef"
  | "viewportWidthRef"
  | "pullUpGestureRef"
  | "pullUpRevealDistanceRef"
  | "pendingLatestJumpRef"
  | "pendingFirstJumpRef"
  | "pendingResponseJumpRef"
>;

/** スクロール制御が利用するcoreの依存だけを公開する。 */
type ScrollCoreDependencies = Pick<
  ThreadScreenCore,
  | "invalidateScrollbarScroll"
  | "cancelSearchRestoreKeyboardTimer"
  | "cancelSearchAnchorRequest"
  | "issueSearchAnchorRequest"
  | "discardSearchReturnPosition"
  | "captureCurrentSearchPosition"
  | "prepareSearchRestoreViewport"
  | "clearSearchConditions"
  | "cancelIdleReadPositionFlush"
  | "updateActivityScrollbarMetrics"
  | "interruptInitialEndRestoreAtCurrentPosition"
  | "dispatchScrollGestureEvent"
  | "cancelActiveScrollGesture"
  | "cancelPostedResponseEndIntent"
  | "cancelPostedResponseEndIntentForSearchOpen"
  | "scrollToLatestResponse"
  | "handleListScrollEnd"
  | "handleContentEndNavigationSnapshotChange"
>;

/** スクロール制御が利用するpresentationの依存だけを公開する。 */
type ScrollPresentationDependencies = Pick<ThreadPresentation, "displayedDat">;

/**
 * 仮想リストの座標移動、スクロールバー同期、初期位置復元を管理する。
 * @param runtime スレッド画面の共有ランタイム。
 * @param core 閲覧位置と末尾遷移の基礎操作。
 * @param presentation 現在の表示モデル。
 * @returns ナビゲーションと画面描画が利用するスクロール操作。
 */
export function useThreadScrollController(
  runtime: ScrollRuntimeDependencies,
  core: ScrollCoreDependencies,
  presentation: ScrollPresentationDependencies,
) {
  const {
    url,
    initialCacheAbsent,
    initialResponseNumber,
    interactionSettings,
    parsedDat,
    setPopupHistory,
    setSearchRestoreViewportReady,
    rawSearchActive,
    renderedSearchActive,
    searchVisible,
    setSearchVisible,
    refreshing,
    viewportWidth,
    setViewportWidth,
    setViewportHeight,
    setViewportLayoutObserved,
    storedReadPosition,
    initialListPosition,
    setInitialListPosition,
    initialThreadLoadResolution,
    initialRenderReady,
    setInitialRenderReady,
    initialScrollbarPositionReady,
    setInitialScrollbarPositionReady,
    initialRenderOverlayRef,
    listRef,
    searchOpenedRef,
    searchReturnPositionRef,
    searchRestorePendingRef,
    renderedSearchActiveRef,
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
    scrollOffsetRef,
    scrollMotionRef,
    scrollbarSettleTokenRef,
    activeScrollbarTargetRef,
    pendingScrollbarTargetRef,
    listContentHeightRef,
    scrollbarContentHeightRef,
    listViewportHeightRef,
    viewportWidthRef,
    pullUpGestureRef,
    pullUpRevealDistanceRef,
    pendingLatestJumpRef,
    pendingFirstJumpRef,
    pendingResponseJumpRef,
  } = runtime;
  const {
    invalidateScrollbarScroll,
    cancelSearchRestoreKeyboardTimer,
    cancelSearchAnchorRequest,
    issueSearchAnchorRequest,
    discardSearchReturnPosition,
    captureCurrentSearchPosition,
    prepareSearchRestoreViewport,
    clearSearchConditions,
    cancelIdleReadPositionFlush,
    updateActivityScrollbarMetrics,
    interruptInitialEndRestoreAtCurrentPosition,
    dispatchScrollGestureEvent,
    cancelActiveScrollGesture,
    cancelPostedResponseEndIntent,
    cancelPostedResponseEndIntentForSearchOpen,
    scrollToLatestResponse,
    handleListScrollEnd,
    handleContentEndNavigationSnapshotChange,
  } = core;
  const { displayedDat } = presentation;
  const initialListLoadCompletedRef = useRef(false);

  /** 対象セルの配置後、nativeでは即時命令、WebではReact状態でマスクを消す。 */
  const releaseInitialRenderOverlay = useCallback(() => {
    if (!initialListLoadCompletedRef.current) return;
    if (Platform.OS !== "web") {
      initialRenderOverlayRef.current?.setNativeProps({ pointerEvents: "none", style: { opacity: 0 } });
      traceThreadLayout("initial-overlay-native-hidden");
    }
    setInitialRenderReady(true);
  }, [initialRenderOverlayRef, setInitialRenderReady]);

  /** 初期位置確定後のnative座標を、次の描画フレームを待たずスクロールバーへ渡す。 */
  useLayoutEffect(() => {
    if (!initialScrollbarPositionReady) return;
    updateActivityScrollbarMetrics();
  }, [initialScrollbarPositionReady, updateActivityScrollbarMetrics]);

  /** 指定レスを一覧の上寄りへ移動し、本文をすぐ確認できる状態にする。 */
  const scrollToResponse = useCallback(
    (responseNumber: number) => {
      // 検索解除やツリー切替で表示列とリストの世代がずれた場合だけ走査へ戻す。
      const position = listRef.current?.getIndexForItemKey(String(responseNumber)) ?? -1;
      const index =
        displayedDat[position]?.index === responseNumber
          ? position
          : displayedDat.findIndex((item) => item.index === responseNumber);
      if (index < 0) return false;
      cancelPostedResponseEndIntent();
      interruptInitialEndRestoreAtCurrentPosition();
      listRef.current?.scrollToIndex({ index, animated: true, viewPosition: 0.12 });
      return true;
    },
    [cancelPostedResponseEndIntent, displayedDat, interruptInitialEndRestoreAtCurrentPosition, listRef],
  );

  /** ポップアップを閉じ、検索中なら絞り込み解除後に選択レスへ移動する。 */
  const handleJumpToResponse = useCallback(
    (responseNumber: number) => {
      setPopupHistory([]);
      cancelPostedResponseEndIntent();
      pendingLatestJumpRef.current = false;
      pendingFirstJumpRef.current = false;
      const searchWasActive =
        rawSearchActiveRef.current || renderedSearchActiveRef.current || searchReturnPositionRef.current !== null;
      discardSearchReturnPosition();
      if (searchWasActive) {
        pendingResponseJumpRef.current = responseNumber;
        clearSearchConditions(false);
        return;
      }
      pendingResponseJumpRef.current = null;
      scrollToResponse(responseNumber);
    },
    [
      cancelPostedResponseEndIntent,
      discardSearchReturnPosition,
      scrollToResponse,
      clearSearchConditions,
      rawSearchActiveRef.current,
      renderedSearchActiveRef.current,
      searchReturnPositionRef.current,
      pendingResponseJumpRef,
      setPopupHistory,
      pendingFirstJumpRef,
      pendingLatestJumpRef,
    ],
  );

  useEffect(() => {
    const responseNumber = pendingResponseJumpRef.current;
    if (responseNumber === null || rawSearchActive || renderedSearchActive || refreshing) return;
    const animationFrame = requestAnimationFrame(() => {
      if (scrollToResponse(responseNumber)) pendingResponseJumpRef.current = null;
    });
    return () => cancelAnimationFrame(animationFrame);
  }, [
    rawSearchActive,
    refreshing,
    scrollToResponse,
    renderedSearchActive,
    pendingResponseJumpRef.current,
    pendingResponseJumpRef,
  ]);

  /** 現在のピクセル位置を軽量に記録する。 */
  const handleListScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      cancelIdleReadPositionFlush();
      const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
      const measuredAt = Date.now();
      const previousMotion = scrollMotionRef.current;
      const elapsed = measuredAt - previousMotion.measuredAt;
      const hasRecentSpeedSample = elapsed > 0 && elapsed <= EDGE_NAVIGATION_SCROLL_SAMPLE_MAX_AGE;
      const speed = hasRecentSpeedSample ? (Math.abs(contentOffset.y - previousMotion.offset) * 1_000) / elapsed : 0;
      scrollMotionRef.current = { offset: contentOffset.y, measuredAt, speed };
      dispatchScrollGestureEvent({ offset: contentOffset.y, type: "SCROLL" });
      const responseEndOffset = Platform.OS === "web" ? undefined : listRef.current?.getResponseEndOffset();
      const pullUpMetrics =
        responseEndOffset === undefined
          ? null
          : getPullUpScrollMetrics({
              contentOffsetY: contentOffset.y,
              responseEndOffset,
            });
      const pullUpGesture = pullUpGestureRef.current;
      if (
        pullUpGesture !== null &&
        (responseEndOffset === undefined ||
          contentOffset.y + PULL_UP_RESPONSE_END_TOLERANCE >= responseEndOffset ||
          pullUpGesture.pendingResponseEnd !== null ||
          pullUpGesture.responseEnd !== null)
      ) {
        // 末尾へ近づくまでは可動域を計算せず、到達済みなら戻り操作による解除も観測する。
        pullUpGestureRef.current = observePullUpRefreshGesture(
          pullUpGesture,
          listRef.current?.getResponseEndSnapshot() ?? null,
          contentOffset.y,
        );
      }
      pullUpRevealDistanceRef.current = pullUpMetrics?.revealDistance ?? 0;
      scrollOffsetRef.current = Math.max(
        0,
        pullUpMetrics ? Math.min(contentOffset.y, pullUpMetrics.baselineOffset) : contentOffset.y,
      );
      listContentHeightRef.current = pullUpMetrics
        ? pullUpMetrics.baselineOffset + layoutMeasurement.height
        : contentSize.height;
      listViewportHeightRef.current = layoutMeasurement.height;
      updateActivityScrollbarMetrics(true);
    },
    [
      cancelIdleReadPositionFlush,
      dispatchScrollGestureEvent,
      updateActivityScrollbarMetrics,
      pullUpGestureRef,
      pullUpRevealDistanceRef,
      listRef.current?.getResponseEndSnapshot,
      listRef.current?.getResponseEndOffset,
      scrollMotionRef.current,
      scrollMotionRef,
      scrollOffsetRef,
      listViewportHeightRef,
      listContentHeightRef,
    ],
  );

  /** スクロール移動を直列化し、処理中に届いた要求は最新の1件だけ残す。 */
  const drainScrollbarScrollQueue = useCallback(
    function drainScrollbarScrollQueue() {
      if (activeScrollbarTargetRef.current !== null) return;
      const target = pendingScrollbarTargetRef.current;
      pendingScrollbarTargetRef.current = null;
      const list = listRef.current;
      if (!target || !list) return;
      const requestToken = scrollbarSettleTokenRef.current;
      activeScrollbarTargetRef.current = target.position;
      const finishTarget = () => {
        activeScrollbarTargetRef.current = null;
        if (target.settle && requestToken === scrollbarSettleTokenRef.current) {
          list.recomputeViewableItems();
          handleListScrollEnd();
        }
        drainScrollbarScrollQueue();
      };
      if (target.offset !== null) {
        list.scrollToOffset({ offset: target.offset, animated: false, continuous: true });
        finishTarget();
        return;
      }
      void list
        .scrollToIndex({
          index: target.index,
          animated: false,
          continuous: true,
          viewPosition: target.viewPosition,
        })
        .catch(() => undefined)
        .finally(finishTarget);
    },
    [
      handleListScrollEnd,
      pendingScrollbarTargetRef,
      listRef.current,
      activeScrollbarTargetRef.current,
      activeScrollbarTargetRef,
      scrollbarSettleTokenRef,
    ],
  );

  /** カスタムスクロールバーから受け取った表示レスindexを、最新優先で移動キューへ積む。 */
  const handleScrollbarScroll = useCallback(
    (index: number, settle = false) => {
      cancelPostedResponseEndIntent("scrollbar");
      // 復元が済んだ後は、移動先の配置だけを更新する。移動前の可視帯を毎回再計算しない。
      if (!restoreCompletedRef.current || initialEndRestoreRuntimeRef.current !== null)
        interruptInitialEndRestoreAtCurrentPosition();
      if (!searchVisible && searchRestorePendingRef.current) discardSearchReturnPosition();
      else cancelSearchAnchorRequest();
      const maximumIndex = Math.max(0, displayedDatRef.current.length - 1);
      const targetPosition = Math.min(maximumIndex, Math.max(0, index));
      const targetIndex = Math.round(targetPosition);
      if (
        !settle &&
        activeScrollbarTargetRef.current !== null &&
        Math.abs(activeScrollbarTargetRef.current - targetPosition) < 0.01
      ) {
        pendingScrollbarTargetRef.current = null;
        return;
      }
      if (
        !settle &&
        pendingScrollbarTargetRef.current &&
        Math.abs(pendingScrollbarTargetRef.current.position - targetPosition) < 0.01
      )
        return;
      const viewPosition = targetIndex === 0 ? 0 : targetIndex === maximumIndex ? 1 : 0.5;
      const lowerIndex = Math.floor(targetPosition);
      const upperIndex = Math.ceil(targetPosition);
      listRef.current?.prepareScrollTarget?.(targetPosition);
      const lowerLayout = listRef.current?.getLayout(lowerIndex);
      const upperLayout = listRef.current?.getLayout(upperIndex);
      let offset: number | null = null;
      if (lowerLayout && upperLayout && listViewportHeightRef.current > 0 && listContentHeightRef.current > 0) {
        const fraction = targetPosition - lowerIndex;
        const lowerCenter = lowerLayout.y + lowerLayout.height / 2;
        const upperCenter = upperLayout.y + upperLayout.height / 2;
        const interpolatedCenter = lowerCenter + (upperCenter - lowerCenter) * fraction;
        const maximumOffset = Math.max(0, listContentHeightRef.current - listViewportHeightRef.current);
        offset =
          targetPosition <= 0
            ? 0
            : targetPosition >= maximumIndex
              ? maximumOffset
              : Math.min(maximumOffset, Math.max(0, interpolatedCenter - listViewportHeightRef.current / 2));
      }
      scrollbarSettleTokenRef.current += 1;
      pendingScrollbarTargetRef.current = {
        index: targetIndex,
        offset,
        position: targetPosition,
        viewPosition,
        settle,
      };
      drainScrollbarScrollQueue();
    },
    [
      cancelSearchAnchorRequest,
      cancelPostedResponseEndIntent,
      discardSearchReturnPosition,
      drainScrollbarScrollQueue,
      initialEndRestoreRuntimeRef,
      interruptInitialEndRestoreAtCurrentPosition,
      restoreCompletedRef,
      searchVisible,
      displayedDatRef.current.length,
      pendingScrollbarTargetRef.current,
      listContentHeightRef.current,
      listRef.current?.getLayout,
      listRef.current?.prepareScrollTarget,
      listViewportHeightRef.current,
      pendingScrollbarTargetRef,
      searchRestorePendingRef.current,
      scrollbarSettleTokenRef,
      activeScrollbarTargetRef.current,
    ],
  );

  /** 端点は到達確認へ接続し、中間位置は同じ小数座標の配置命令を最後に確定する。 */
  const handleScrollbarDragEnd = useCallback(
    (index: number) => {
      const list = listRef.current;
      const maximumIndex = Math.max(0, displayedDatRef.current.length - 1);
      handleScrollbarScroll(index, index > 0 && index < maximumIndex);
      if (!list) return;
      if (index <= 0) {
        invalidateScrollbarScroll();
        list.scrollToStart({ continuous: true });
        list.recomputeViewableItems();
        handleListScrollEnd();
        return;
      }
      if (index >= maximumIndex) {
        invalidateScrollbarScroll();
        scrollToLatestResponse("scrollbar");
        return;
      }
    },
    [
      handleListScrollEnd,
      handleScrollbarScroll,
      invalidateScrollbarScroll,
      scrollToLatestResponse,
      listRef.current,
      displayedDatRef.current.length,
    ],
  );

  const initialScopeReady = initialThreadScopeUrlRef.current === url;
  // 読み込み済みのレス・閲覧位置・幅が揃った描画で、仮想リストへ初期位置を渡す。
  const pendingInitialListPosition = useMemo<InitialListPosition | null>(() => {
    if (initialListPosition?.url === url || !initialScopeReady || parsedDat.length === 0 || viewportWidth === 0) {
      return null;
    }

    if (initialResponseNumber !== undefined) {
      const targetIndex = Math.max(0, resolveThreadReadRestoreIndex(displayedDat, initialResponseNumber, 0));
      return {
        url,
        targetResponseNumber: displayedDat[targetIndex]?.index ?? initialResponseNumber,
        offsetWithinResponse: 0,
        readBoundaryResponseNumber: null,
        readBoundaryViewportOffset: null,
        viewPosition: 0,
        sourceReadPosition: null,
      };
    }
    if (storedReadPosition?.url !== url) return null;

    const position = storedReadPosition.position;
    if (position === null) {
      return {
        url,
        targetResponseNumber: displayedDat[0]?.index ?? 1,
        offsetWithinResponse: 0,
        readBoundaryResponseNumber: null,
        readBoundaryViewportOffset: null,
        viewPosition: 0,
        sourceReadPosition: null,
      };
    }

    const restoreTarget = resolveThreadReadRestoreTarget(position, parsedDat.length, viewportWidth);
    return {
      url,
      targetResponseNumber: restoreTarget.responseNumber,
      offsetWithinResponse: restoreTarget.offsetWithinResponse,
      readBoundaryResponseNumber: restoreTarget.readBoundaryResponseNumber,
      readBoundaryViewportOffset: restoreTarget.readBoundaryViewportOffset,
      viewPosition: restoreTarget.viewPosition,
      sourceReadPosition: position,
    };
  }, [
    displayedDat,
    initialListPosition,
    initialResponseNumber,
    initialScopeReady,
    parsedDat.length,
    storedReadPosition,
    url,
    viewportWidth,
  ]);
  // 画面が利用した位置を保存し、その後のDAT更新では初期位置を選び直さない。
  useLayoutEffect(() => {
    if (pendingInitialListPosition && parsedDatRef.current === parsedDat) {
      setInitialListPosition(pendingInitialListPosition);
    }
  }, [parsedDat, parsedDatRef, pendingInitialListPosition, setInitialListPosition]);

  const currentInitialListPosition = useMemo(
    () =>
      initialListPosition?.url === url
        ? resolveCurrentInitialListPosition(initialListPosition, parsedDat.length, viewportWidth)
        : pendingInitialListPosition,
    [initialListPosition, parsedDat.length, pendingInitialListPosition, url, viewportWidth],
  );

  const initialListTargetIndex = useMemo(
    () =>
      currentInitialListPosition
        ? resolveThreadReadRestoreIndex(
            displayedDat,
            currentInitialListPosition.targetResponseNumber,
            currentInitialListPosition.viewPosition,
          )
        : -1,
    [currentInitialListPosition, displayedDat],
  );

  const initialReadBoundaryTargetIndex = useMemo(
    () =>
      !currentInitialListPosition || currentInitialListPosition.readBoundaryResponseNumber === null
        ? -1
        : resolveThreadReadRestoreIndex(displayedDat, currentInitialListPosition.readBoundaryResponseNumber, 0),
    [currentInitialListPosition, displayedDat],
  );

  /** 閲覧位置の復元判定に使うレス一覧の表示幅を記録する。 */
  const handleListLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const scrollbarWidth = interactionSettings.threadScrollbarEnabled ? interactionSettings.threadScrollbarWidth : 0;
      const fallbackWidth = Math.round(Math.max(0, event.nativeEvent.layout.width - scrollbarWidth));
      listViewportHeightRef.current = event.nativeEvent.layout.height;
      viewportWidthRef.current = fallbackWidth;
      setViewportHeight(event.nativeEvent.layout.height);
      setViewportWidth(fallbackWidth);
      if (fallbackWidth > 0 && event.nativeEvent.layout.height > 0) {
        setViewportLayoutObserved(true);
        if (Platform.OS === "android")
          rememberThreadViewportWidth(Dimensions.get("window"), scrollbarWidth, fallbackWidth);
      }
      updateActivityScrollbarMetrics();
    },
    [
      interactionSettings.threadScrollbarEnabled,
      interactionSettings.threadScrollbarWidth,
      updateActivityScrollbarMetrics,
      viewportWidthRef,
      setViewportWidth,
      setViewportHeight,
      setViewportLayoutObserved,
      listViewportHeightRef,
    ],
  );

  /** 初回表示やセル再測定で変わったコンテンツ高を、画面外取得判定などへ反映する。 */
  const handleListContentSizeChange = useCallback(
    (_width: number, height: number) => {
      if (Platform.OS === "web") listContentHeightRef.current = height;
    },
    [listContentHeightRef],
  );

  /** 更新用フッターを含まないレス本文高を、位置保存とつまみ高の計算へ反映する。 */
  const handleResponseContentSizeChange = useCallback(
    (height: number) => {
      const responseContentHeight = Math.max(0, height);
      listContentHeightRef.current = responseContentHeight;
      scrollbarContentHeightRef.current = responseContentHeight;
      updateActivityScrollbarMetrics();
    },
    [updateActivityScrollbarMetrics, scrollbarContentHeightRef, listContentHeightRef],
  );

  /** 先頭表示とキャッシュ済み復元は目的レスの実測で表示し、他の初回復元は安定通知を待つ。 */
  const handleItemLayoutMeasured = useCallback(
    (measuredIndex: number) => {
      const runtime = initialEndRestoreRuntimeRef.current;
      // 復元後の再マウントでは、計測のたびに保存位置を探し直さない。
      if (!runtime && restoreCompletedRef.current) return;
      const currentList = listRef.current;
      if (!currentList) return;
      const position = runtime?.url === urlRef.current ? runtime.position : currentInitialListPosition;
      if (!position || position.url !== urlRef.current || runtime?.overlayReleased) return;
      const currentPosition = resolveCurrentInitialListPosition(
        position,
        parsedDatRef.current.length,
        viewportWidthRef.current,
      );
      if (!runtime && currentPosition.viewPosition !== 0) return;
      // 既読線を基準にする復元は、可視帯全体の実測後に推定高の端数を取り除く。
      if (!runtime && currentPosition.readBoundaryResponseNumber !== null) return;
      const currentItems = displayedDatRef.current;
      const targetIndex = resolveThreadReadRestoreIndex(
        currentItems,
        currentPosition.targetResponseNumber,
        currentPosition.viewPosition,
      );
      const uncachedStartReady =
        !runtime &&
        currentPosition.sourceReadPosition === null &&
        targetIndex === 0 &&
        currentPosition.viewPosition === 0 &&
        currentPosition.offsetWithinResponse === 0;
      if (initialCacheAbsent && !uncachedStartReady) return;
      if (
        measuredIndex !== targetIndex ||
        !currentList.isLayoutMeasured(targetIndex) ||
        !currentList.isContentReady(targetIndex)
      )
        return;
      if (!runtime) {
        scrollOffsetRef.current = currentList.getScrollAnchor()?.offset ?? scrollOffsetRef.current;
        currentList.recomputeViewableItems();
        restoreCompletedRef.current = true;
        releaseInitialRenderOverlay();
        if (
          shouldRevealInitialScrollbar({
            initialCacheAbsent,
            initialThreadLoadResolved: initialThreadLoadResolvedRef.current,
            restoreCompleted: true,
          })
        ) {
          setInitialScrollbarPositionReady(true);
        }
        return;
      }
      clearTimer(initialEndRestoreTimerRef);
      runtime.overlayReleased = true;
      releaseInitialRenderOverlay();
    },
    [
      displayedDatRef,
      currentInitialListPosition,
      initialCacheAbsent,
      initialThreadLoadResolvedRef,
      initialEndRestoreRuntimeRef,
      initialEndRestoreTimerRef,
      listRef,
      parsedDatRef,
      restoreCompletedRef,
      scrollOffsetRef,
      releaseInitialRenderOverlay,
      setInitialScrollbarPositionReady,
      urlRef,
      viewportWidthRef.current,
    ],
  );

  /** 仮想リストの描画後に、最新レス数で再判定した保存位置または末尾へ配置する。 */
  const applyInitialListPosition = useCallback(
    (position: InitialListPosition) => {
      traceThreadLayout("initial-position-apply", {
        restoreCompleted: restoreCompletedRef.current,
        viewPosition: position.viewPosition,
      });
      if (restoreCompletedRef.current) return;
      const activeEndRuntime = initialEndRestoreRuntimeRef.current;
      const reusableEndRuntime =
        activeEndRuntime?.url === position.url && activeEndRuntime.endRequestId !== null ? activeEndRuntime : null;
      let applyId = reusableEndRuntime?.id ?? ++initialEndRestoreSequenceRef.current;
      if (!reusableEndRuntime) clearTimer(initialEndRestoreTimerRef);
      const applySavedPosition = () => {
        if (initialEndRestoreSequenceRef.current !== applyId || urlRef.current !== position.url) return;
        const currentList = listRef.current;
        if (!currentList) return;
        const currentPosition = resolveCurrentInitialListPosition(
          position,
          parsedDatRef.current.length,
          viewportWidthRef.current,
        );
        const currentItems = displayedDatRef.current;
        const targetIndex = resolveThreadReadRestoreIndex(
          currentItems,
          currentPosition.targetResponseNumber,
          currentPosition.viewPosition,
        );
        if (targetIndex < 0) return;
        if (currentPosition.viewPosition === 1) {
          if (reusableEndRuntime && initialEndRestoreRuntimeRef.current === reusableEndRuntime) {
            traceThreadLayout("initial-end-request-reused", {
              requestId: reusableEndRuntime.endRequestId,
              responseCount: parsedDatRef.current.length,
            });
            handleContentEndNavigationSnapshotChange(currentList.getContentEndNavigationSnapshot());
            handleItemLayoutMeasured(targetIndex);
            return;
          }
          // 推定高の一時的な末尾では確定せず、セル実測とnative contentSizeの反映後まで追従する。
          const previousRuntime = initialEndRestoreRuntimeRef.current;
          clearTimer(initialEndRestoreTimerRef);
          const runtime: InitialEndRestoreRuntime = {
            endRequestId: null,
            id: applyId,
            overlayReleased: previousRuntime?.url === position.url && previousRuntime.overlayReleased,
            position,
            url: position.url,
          };
          initialEndRestoreRuntimeRef.current = runtime;
          runtime.endRequestId = currentList.scrollToEnd("initial-restore");
          handleContentEndNavigationSnapshotChange(currentList.getContentEndNavigationSnapshot());
          handleItemLayoutMeasured(targetIndex);
          if (runtime.overlayReleased) return;
          initialEndRestoreTimerRef.current = setTimeout(() => {
            if (
              initialEndRestoreRuntimeRef.current !== runtime ||
              initialEndRestoreSequenceRef.current !== runtime.id ||
              urlRef.current !== runtime.url
            )
              return;
            initialEndRestoreTimerRef.current = null;
            const fallbackPosition = resolveCurrentInitialListPosition(
              runtime.position,
              parsedDatRef.current.length,
              viewportWidthRef.current,
            );
            if (fallbackPosition.viewPosition === 0) {
              applySavedPosition();
              return;
            }
            traceThreadLayout("initial-end-fallback", {
              requestId: runtime.endRequestId,
              restoreCompleted: restoreCompletedRef.current,
            });
            runtime.overlayReleased = true;
            runtime.endRequestId = currentList.scrollToEnd("initial-restore");
            releaseInitialRenderOverlay();
          }, INITIAL_END_RESTORE_FALLBACK_DELAY);
          return;
        }

        if (reusableEndRuntime && initialEndRestoreRuntimeRef.current === reusableEndRuntime) {
          applyId = ++initialEndRestoreSequenceRef.current;
        }
        clearTimer(initialEndRestoreTimerRef);
        initialEndRestoreRuntimeRef.current = null;
        currentList.interruptContentEndRequest("navigation");
        const targetLayout = currentList.getLayout(targetIndex);
        const referenceIndex =
          currentPosition.readBoundaryResponseNumber === null
            ? -1
            : resolveThreadReadRestoreIndex(currentItems, currentPosition.readBoundaryResponseNumber, 0);
        const referenceLayout = referenceIndex < 0 ? undefined : currentList.getLayout(referenceIndex);
        const logicalOffset = resolveInitialReadLogicalOffset(
          targetLayout?.y ?? 0,
          currentPosition.offsetWithinResponse,
          referenceLayout?.y ?? null,
          currentPosition.readBoundaryViewportOffset,
          Platform.OS === "android"
            ? {
                pixelRatio: PixelRatio.get(),
                savedScrollOffset: currentPosition.sourceReadPosition?.scrollOffset ?? null,
              }
            : undefined,
        );
        currentList.scrollToOffset({ animated: false, offset: logicalOffset });
        scrollOffsetRef.current = currentList.getScrollAnchor()?.offset ?? scrollOffsetRef.current;
        requestAnimationFrame(() => {
          if (initialEndRestoreSequenceRef.current !== applyId || urlRef.current !== position.url) return;
          const settledList = listRef.current;
          if (!settledList) return;
          scrollOffsetRef.current = settledList.getScrollAnchor()?.offset ?? scrollOffsetRef.current;
          settledList.recomputeViewableItems();
          restoreCompletedRef.current = true;
          releaseInitialRenderOverlay();
          setInitialScrollbarPositionReady(true);
        });
      };
      // 仮想モデルから求めた保存位置へ直接揃え、セル実測は待たない。
      applySavedPosition();
    },
    [
      scrollOffsetRef,
      initialEndRestoreTimerRef,
      initialEndRestoreSequenceRef,
      parsedDatRef,
      listRef,
      initialEndRestoreRuntimeRef,
      handleContentEndNavigationSnapshotChange,
      handleItemLayoutMeasured,
      urlRef,
      viewportWidthRef,
      releaseInitialRenderOverlay,
      setInitialScrollbarPositionReady,
      restoreCompletedRef,
      displayedDatRef,
    ],
  );

  /** 仮想リストの初回描画後に、保存位置の表示確定または末尾追従を開始する。 */
  const handleInitialListLoad = useCallback(() => {
    initialListLoadCompletedRef.current = true;
    if (!listRef.current || currentInitialListPosition?.url !== urlRef.current) return;
    if (restoreCompletedRef.current) {
      releaseInitialRenderOverlay();
      return;
    }
    if (
      currentInitialListPosition.viewPosition === 1 ||
      currentInitialListPosition.readBoundaryResponseNumber !== null
    ) {
      applyInitialListPosition(currentInitialListPosition);
      return;
    }
    initialEndRestoreSequenceRef.current += 1;
    clearTimer(initialEndRestoreTimerRef);
    initialEndRestoreRuntimeRef.current = null;
    const settledList = listRef.current;
    scrollOffsetRef.current = settledList.getScrollAnchor()?.offset ?? scrollOffsetRef.current;
    settledList.recomputeViewableItems();
    restoreCompletedRef.current = true;
    releaseInitialRenderOverlay();
    if (
      shouldRevealInitialScrollbar({
        initialCacheAbsent,
        initialThreadLoadResolved: initialThreadLoadResolvedRef.current,
        restoreCompleted: true,
      })
    ) {
      setInitialScrollbarPositionReady(true);
    }
  }, [
    applyInitialListPosition,
    currentInitialListPosition,
    initialCacheAbsent,
    initialEndRestoreRuntimeRef,
    initialEndRestoreSequenceRef,
    initialEndRestoreTimerRef,
    initialThreadLoadResolvedRef,
    listRef,
    restoreCompletedRef,
    scrollOffsetRef,
    releaseInitialRenderOverlay,
    setInitialScrollbarPositionReady,
    urlRef,
  ]);

  /** 初期末尾追従中にレス一覧が変わったら、新着判定をやり直して同じフレームから補正する。 */
  // biome-ignore lint/correctness/useExhaustiveDependencies: 復元runtimeは可変refから実行時に読み、依存化による同一要求の再発行を防ぐ。
  useLayoutEffect(() => {
    const runtime = initialEndRestoreRuntimeRef.current;
    // 保存済み末尾はonLoadの共通待機より先に追従を開始し、実測とnative到達確認へ委ねる。
    if (
      !runtime &&
      !initialCacheAbsent &&
      !restoreCompletedRef.current &&
      listRef.current &&
      currentInitialListPosition?.url === url &&
      currentInitialListPosition.viewPosition === 1
    ) {
      applyInitialListPosition(currentInitialListPosition);
      return;
    }
    if (
      !runtime ||
      runtime.url !== url ||
      (initialThreadLoadResolution !== null && initialThreadLoadResolution.url !== url)
    )
      return;
    applyInitialListPosition(runtime.position);
  }, [
    applyInitialListPosition,
    currentInitialListPosition,
    displayedDat,
    initialCacheAbsent,
    initialThreadLoadResolution,
    parsedDat,
    url,
    viewportWidth,
  ]);

  /**
   * 検索欄の表示状態を切り替え、閉じる場合は検索語を消去する。
   */
  const toggleSearch = useCallback(() => {
    if (!searchVisible && !initialRenderReady) return;
    if (!searchVisible) {
      cancelPostedResponseEndIntentForSearchOpen();
      cancelActiveScrollGesture();
    }
    interruptInitialEndRestoreAtCurrentPosition();
    if (searchVisible) {
      prepareSearchRestoreViewport();
      clearSearchConditions();
      issueSearchAnchorRequest(true);
    } else {
      cancelSearchRestoreKeyboardTimer();
      const storedPosition = searchReturnPositionRef.current;
      if (!storedPosition || storedPosition.url !== urlRef.current) {
        searchReturnPositionRef.current = captureCurrentSearchPosition();
      }
      searchRestorePendingRef.current = false;
      searchOpenedRef.current = true;
      setSearchRestoreViewportReady(true);
    }
    setSearchVisible(!searchVisible);
  }, [
    cancelSearchRestoreKeyboardTimer,
    cancelActiveScrollGesture,
    cancelPostedResponseEndIntentForSearchOpen,
    captureCurrentSearchPosition,
    issueSearchAnchorRequest,
    initialRenderReady,
    interruptInitialEndRestoreAtCurrentPosition,
    prepareSearchRestoreViewport,
    searchVisible,
    clearSearchConditions,
    searchReturnPositionRef.current,
    searchReturnPositionRef,
    setSearchVisible,
    searchRestorePendingRef,
    urlRef.current,
    setSearchRestoreViewportReady,
    searchOpenedRef,
  ]);

  return {
    handleJumpToResponse,
    handleListScroll,
    handleScrollbarScroll,
    handleScrollbarDragEnd,
    initialListTargetIndex,
    initialReadBoundaryTargetIndex,
    currentInitialListPosition,
    handleListLayout,
    handleListContentSizeChange,
    handleResponseContentSizeChange,
    handleItemLayoutMeasured,
    handleInitialListLoad,
    toggleSearch,
  };
}

export type ThreadScrollController = ReturnType<typeof useThreadScrollController>;
