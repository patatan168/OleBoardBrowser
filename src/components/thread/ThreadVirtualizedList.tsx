/** 可変高レスの描画範囲・位置補正と、描画待ちから独立した画面側の仮表示を管理する。 */
import { totalMemory } from "expo-device";
import {
  type ForwardedRef,
  forwardRef,
  type ReactElement,
  useCallback,
  useContext,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  findNodeHandle,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  PixelRatio,
  Platform,
  type ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { GestureDetector } from "react-native-gesture-handler";
import Animated, { useAnimatedRef, useSharedValue } from "react-native-reanimated";
import { MediaPreviewPriorities } from "@/components/media/MediaPreviewPriorityContext";
import { IgnoreHistorySwipeContext, WEB_HISTORY_SWIPE_SCROLL_STYLE } from "@/components/navigation/useHistorySwipe";
import {
  getResponseScrollMountRange,
  getTallResponseMountRange,
  RESPONSE_SCROLL_MOUNT_RESERVE_VIEWPORTS,
} from "@/functions/thread/prioritizedMountRange";
import {
  createPullUpResponseEndSnapshot,
  measureResponseEndGeometry,
  PULL_UP_RESPONSE_END_TOLERANCE,
  type PullUpResponseEndSnapshot,
  resolvePullUpResponseEndGeometry,
} from "@/functions/thread/pullUpRefresh";
import {
  prepareVirtualizedScrollTarget,
  refineVisibleItemEstimates,
} from "@/functions/thread/refineVisibleItemEstimates";
import { resolveResponseBodyTaskPriority } from "@/functions/thread/responseBodyFrameScheduler";
import type {
  ResponseEndNavigationInterruptionReason,
  ResponseEndNavigationOwner,
} from "@/functions/thread/responseEndNavigation";
import { createResponseEndNavigationController } from "@/functions/thread/responseEndNavigationController";
import { getThreadLayoutAuditModelId } from "@/functions/thread/threadLayoutAudit";
import { isThreadLayoutTraceEnabled, traceThreadLayout } from "@/functions/thread/threadLayoutTrace";
import { resolveInitialReadLogicalOffset } from "@/functions/thread/threadReadPosition";
import {
  getPopupDrawReserve,
  getThreadDrawDistance,
  getThreadMediaReserve,
} from "@/functions/thread/threadRenderBudget";
import { getThreadScrollbarViewportCenterIndex } from "@/functions/thread/threadScrollbar";
import { needsVirtualizedPreparation } from "@/functions/thread/virtualizedPreparation";
import {
  areRangesEqual,
  calculateVirtualizedDrawRange,
  calculateVirtualizedRenderRange,
  clampVirtualizedRenderRange,
  EMPTY_VIRTUALIZED_RENDER_RANGE,
  getAdaptiveVirtualizedDrawDistance,
  getDirectionalVirtualizedPriorityRange,
  getEndpointJumpRenderDrawDistance,
  getInitialItemViewPosition,
  getPopupMountRange,
  getThreadVirtualizedWindowMinimumReserve,
  getVirtualizedScrollVelocity,
  mergeVirtualizedRenderRanges,
  resolveVirtualizedTransitionRenderRanges,
  resolveVirtualizedViewportHeight,
  resolveVirtualizedWindowRange,
  updateRetainedItemKeys,
  type VirtualizedRenderRange,
} from "@/functions/thread/virtualizedRenderRange";
import {
  resolveUserScrollCorrectionRebaseOffset,
  shouldApplyVisualCorrectionImmediately,
} from "@/functions/thread/visualCorrectionDebt";
import { createWebScrollCommand } from "@/functions/thread/webScrollCommand";
import { LaidOutScrollPlaceholder } from "./LaidOutScrollPlaceholder";
import {
  driveNativeAutoScroll,
  requiresAnimatedScrollPlaceholderOffset,
  supportsNativeMomentumStop,
  supportsNativeResponseMountedCellCoverage,
  supportsNativeScrollCorrection,
} from "./NativeThreadScrollPlaceholder";
import { createNativeAutoScroll } from "./nativeAutoScroll";
import { ResponseBodyFrameContext, useResponseBodyFrameScheduler } from "./ResponseBodyFrameContext";
import type { ItemLayoutMeasurement } from "./StabilizedItemContainer";
import { ThreadCompetingGestureProvider } from "./ThreadCompetingGestureContext";
import { ThreadVirtualizedCell } from "./ThreadVirtualizedCell";
import type {
  CommitResponseLayout,
  ThreadVirtualizedListAnchorRequest,
  ThreadVirtualizedListContentEndNavigationSnapshot,
  ThreadVirtualizedListHandle,
  ThreadVirtualizedListProps,
} from "./ThreadVirtualizedList.types";
import { isExplicitEndpointJumpOwner, useEndpointJumpRender } from "./useEndpointJumpRender";
import { useFastMediaPreparation } from "./useFastMediaPreparation";
import { useNativeScrollCorrection } from "./useNativeScrollCorrection";
import { usePopupInitialPosition } from "./usePopupInitialPosition";
import {
  type LaidOutCoverageSource,
  usePrioritizedMountRanges,
  useTwoPhaseRenderRanges,
} from "./usePrioritizedMountRanges";
import { useScrollPreparationIdle } from "./useScrollPreparationIdle";
import { useThreadAnchorSettlement } from "./useThreadAnchorSettlement";
import { useThreadInitialLoad } from "./useThreadInitialLoad";
import { useThreadScrollGesture } from "./useThreadScrollGesture";
import { useVisualCorrectionDebt } from "./useVisualCorrectionDebt";
import { resolveThreadVirtualizedAnchorRequest } from "./virtualized/threadVirtualizedAnchor";
import {
  createPreparedHeightReader,
  type HeightIndex,
  rememberMeasuredHeight,
} from "./virtualized/threadVirtualizedHeightIndex";
import { createThreadVirtualizedModelTransition } from "./virtualized/threadVirtualizedModelTransition";
import { useThreadViewableItems } from "./virtualized/useThreadViewableItems";

import {
  captureRefreshViewportAnchor,
  matchesReadBoundary,
  type ReadBoundaryAnchor,
  type RefreshViewportAnchor,
  resolveReadBoundaryMeasurement,
  resolveReadBoundaryTransitionOffset,
  resolveRefreshViewportOffset,
  resolveVisibleReadBoundary,
} from "./visibleReadBoundary";

export type {
  ThreadVirtualizedListAnchorInterruptionReason,
  ThreadVirtualizedListAnchorRequest,
  ThreadVirtualizedListContentEndNavigationSnapshot,
  ThreadVirtualizedListHandle,
  ThreadVirtualizedListLayout,
  ThreadVirtualizedListScrollAnchor,
  ThreadVisibleRangeHandler,
} from "./ThreadVirtualizedList.types";

type PendingHeaderLayout = { delta: number; applyLayout: CommitResponseLayout };

type VisibleRange = VirtualizedRenderRange;

const DEFAULT_ITEM_HEIGHT = 120;
const MAX_RENDERED_ITEMS = 96;
const IMMEDIATE_SCROLL_LOOKAHEAD_MS = 64;
const FAST_CELL_LOOKAHEAD_MS = 128;
const FAST_BODY_PREPARATION_VELOCITY = 2;
/** 遠距離移動では最初のcommitを少数の完成済みレスに絞り、本文表示開始を優先する。 */
const JUMP_INITIAL_RESPONSE_MOUNT_COUNT = 2;
const RETAINED_ITEM_VIEWPORT_BUDGET = 8;
const RETAINED_ITEM_LIMIT = 24;
const CONTINUOUS_RETAINED_ITEM_VIEWPORT_BUDGET = 2;
const CONTINUOUS_RETAINED_ITEM_LIMIT = 8;
const CONTINUOUS_BODY_HEIGHT_STEP = 32;
const RETAINED_THUMB_VIEWPORT_COUNT = 2;
const CONTENT_BOTTOM_PADDING = 0;
const CONTENT_START_TOLERANCE = 1;

const EMPTY_RANGE = EMPTY_VIRTUALIZED_RENDER_RANGE;
const estimateDefaultItemHeight = () => DEFAULT_ITEM_HEIGHT;

/** 反転してからでは間に合わない長文の末尾を、両側の配置範囲に合わせて準備する。 */
function getReverseBodyPreparationOffset(offset: number, viewportHeight: number) {
  return Math.max(0, offset - viewportHeight * RESPONSE_SCROLL_MOUNT_RESERVE_VIEWPORTS);
}

/**
 * 可変高レスを限定数だけネイティブScrollViewへ載せ、上側の再測定差を慣性中は表示座標から相殺する。
 * @param props レスの描画・高さ推定・スクロール復元と通知の設定。
 * @param forwardedRef 位置の照会や移動に使う一覧の参照。
 * @returns 可変高レスとフッターを含むスクロール領域。
 */
const ThreadVirtualizedListInner = <T,>(
  {
    anchorRequest,
    readBoundaryAnchor,
    data,
    estimatedItemHeight = estimateDefaultItemHeight,
    getItemMountCost,
    mayRenderItemBodyInChunks,
    mayRenderItemMedia,
    getPreparedItemHeight,
    getItemFixedHeightAdjustment,
    getItemLayoutCacheKey,
    itemLayoutCacheKeys,
    initialEstimatedItemHeights,
    initialDataReady = true,
    initialScrollIndex,
    initialScrollAlignment,
    onPositionTimeout,
    preparePopupTree = false,
    initialViewportHeight = 0,
    drawDistance = Platform.OS === "android"
      ? getThreadDrawDistance(initialViewportHeight, totalMemory)
      : initialViewportHeight,
    initialScrollOffsetWithinItem = 0,
    initialScrollReferenceIndex,
    initialScrollReferenceViewportOffset,
    keyExtractor,
    retainedItemsResetKey,
    scrollToStartKey,
    ListFooterComponent,
    onAnchorInterrupted,
    onContentSizeChange,
    onAnchorSettled,
    onContentEndStateChange,
    onContentEndNavigationSnapshotChange,
    onItemLayoutMeasured,
    onLoad,
    onInitialEstimatedItemHeightsReady,
    onMomentumScrollBegin,
    onMomentumScrollEnd,
    onScroll,
    onScrollBeginDrag,
    onScrollEndDrag,
    simultaneousGesture,
    onScrollTouchStart,
    onScrollTouchRelease,
    onScrollTouchCancel,
    onWebUserScrollStart,
    onResponseContentSizeChange,
    pullUpRefreshDistance,
    decelerationRate,
    onVisibleRangeChanged,
    renderItem,
    scrollEnabled = true,
    scrollEventThrottle = 16,
    showsVerticalScrollIndicator,
    persistentScrollbar,
  }: ThreadVirtualizedListProps<T>,
  forwardedRef: ForwardedRef<ThreadVirtualizedListHandle>,
) => {
  const scrollRef = useAnimatedRef<React.ComponentRef<typeof ScrollView>>();
  const [nativeAutoScroll] = useState(() =>
    createNativeAutoScroll(driveNativeAutoScroll, () => findNodeHandle(scrollRef.current) ?? null),
  );
  useEffect(() => nativeAutoScroll.finish, [nativeAutoScroll]);
  const mountedCellContainerRef = useRef<React.ComponentRef<typeof View>>(null);
  const nativeScrollOffset = useSharedValue(0);
  const physicalOffsetRef = useRef(0);
  const lastNativePhysicalOffsetRef = useRef(0);
  const nativeObservationFreshRef = useRef(true);
  const nativeScrollRevisionRef = useRef(0);
  // 親は一覧データより先に配置済みなので、保存位置周辺を最初のcommitから直接マウントできる。
  const viewportHeightRef = useRef(Math.max(0, initialViewportHeight));
  const viewportRevisionRef = useRef(0);
  const correctionDebtRef = useRef(0);
  const pendingItemContentCorrectionRef = useRef<{
    itemKey: string;
    bodyDelta: number;
    header?: PendingHeaderLayout;
  } | null>(null);
  const pendingBoundaryLayoutsRef = useRef(new Map<string, PendingHeaderLayout>());
  const readBoundaryAnchorRef = useRef(readBoundaryAnchor);
  const measuredReadBoundaryRef = useRef<ReadBoundaryAnchor | undefined>(undefined);
  const refreshViewportAnchorRef = useRef<RefreshViewportAnchor | null>(null);
  const scheduleMeasuredLayoutCommitRef = useRef<() => void>(() => {});
  const scrollActiveRef = useRef(false);
  const scrollMotionRef = useRef({ offset: 0, time: 0, velocity: 0 });
  const [mediaPriorities] = useState(() => new MediaPreviewPriorities());
  const observeFastMediaMotion = useFastMediaPreparation(mediaPriorities.setDeferred);
  const laidOutCoverageRef = useRef<LaidOutCoverageSource | null>(null);
  const preparationRequestRef = useRef({ range: EMPTY_RANGE, direction: 0, modelId: -1 });
  const longBodyPreparationRef = useRef({ modelId: -1, index: -1, step: -1 });
  const reverseBodyPreparationRef = useRef({ modelId: -1, index: -1 });
  const [, setPreparationRevision] = useState(0);
  const continuousProgrammaticScrollRef = useRef<false | "navigation" | "autoScroll">(false);
  // 通常スクロールは可視範囲を一括生成し、位置指定ジャンプだけ初回生成数をさらに絞る。
  const prioritizeJumpMountRef = useRef(false);
  const [webScrollCommand] = useState(() => (Platform.OS === "web" ? createWebScrollCommand() : null));
  const rangeFrameRef = useRef<number | null>(null);
  const {
    begin: beginInitialLoad,
    checkCommittedStart,
    contentReadyCacheKeysRef,
    loadedRef: initialLoadNotifiedRef,
    setRequiredRange: setInitialRequiredRange,
    scheduleReadiness: scheduleInitialReadiness,
    transitionsReady: initialPositionTransitionsReady,
    transitionsReadyRef: initialPositionTransitionsReadyRef,
  } = useThreadInitialLoad(initialDataReady, onLoad);
  const measuredLayoutRevisionRef = useRef(0);
  const pendingLayoutStartRef = useRef(Infinity);
  const committedMeasurementRef = useRef<{ model: HeightIndex<T>; revision: number } | null>(null);
  const layoutCommitFrameRef = useRef<number | "microtask" | null>(null);
  const [listId] = useState(() => Symbol("thread-list"));
  const [responseEndController] = useState(createResponseEndNavigationController);
  const pullUpFooterSettleRef = useRef<{ requestId: number; resolve: (settled: boolean) => void } | null>(null);
  const {
    clearPending: clearResponseEndTimers,
    dispatch: dispatchResponseEndEvent,
    getState: getResponseEndState,
    nextRequestId: nextResponseEndRequestId,
  } = responseEndController;
  const nativeContentHeightRef = useRef(0);
  const responseEndRevisionRef = useRef(0);
  const anchorRequestRef = useRef(anchorRequest);
  const contentStartJumpPendingRef = useRef(false);
  const loadedRef = useRef(false);
  const footerHeightRef = useRef(0);
  const { correctionDebt, correctionDebtVisualRef, correctionDebtVisualTargetRef, scheduleVisualCorrectionDebt } =
    useVisualCorrectionDebt();
  const nativeCorrectionSequenceRef = useRef(0);
  const nativeRebaseOffsetRef = useRef(0);
  const nativeRebasePendingRef = useRef(false);
  const committedThumbOffsetsRef = useRef<number[]>([]);
  const [stopMomentumSequence, setStopMomentumSequence] = useState(0);
  /** 座標の変更を待たず、つまみ操作に先行してAndroidの慣性を終了する。 */
  const stopScrollbarMomentum = useCallback(() => {
    if (!supportsNativeMomentumStop) return false;
    setStopMomentumSequence((sequence) => sequence + 1);
    return true;
  }, []);
  const [nativeCorrection, setNativeCorrection] = useNativeScrollCorrection(continuousProgrammaticScrollRef);
  const itemPositionTransitionSuppressionRef = useRef(false);
  const [, forceLayoutRevision] = useState(0);
  const [visibleRange, setVisibleRange] = useState<VisibleRange>(EMPTY_RANGE);
  // 同じ範囲を毎フレームReactへ送らない。commit前の反転も拾えるよう最後の要求を別に持つ。
  const requestedRangeRef = useRef(EMPTY_RANGE);
  const requestedMediaRangeRef = useRef(EMPTY_RANGE);
  const visibleRangeRef = useRef(visibleRange);
  // 配置帯の変化で移動・計測callbackの参照を作り直さず、最後のcommitの窓を読む。
  useLayoutEffect(() => {
    visibleRangeRef.current = visibleRange;
  }, [visibleRange]);
  const [mediaActiveRange, setMediaActiveRange] = useState<VisibleRange>(EMPTY_RANGE);
  const [retainedItemKeys, setRetainedItemKeys] = useState<readonly string[]>([]);
  const committedRetainedItemsResetKeyRef = useRef(retainedItemsResetKey);
  const retainedItemsResetPendingRef = useRef(false);
  const modeSwitchPendingRef = useRef(false);
  const clearRetainedItemsForEndpointJump = useCallback(() => setRetainedItemKeys([]), []);
  const {
    begin: beginEndpointJumpRender,
    cancel: cancelEndpointJumpRender,
    retarget: retargetEndpointJumpRender,
    scheduleExpansion: scheduleEndpointJumpRenderExpansion,
    state: endpointJumpRender,
    stateRef: endpointJumpRenderRef,
  } = useEndpointJumpRender(clearRetainedItemsForEndpointJump);
  const committedModelRef = useRef<HeightIndex<T> | null>(null);
  const committedScrollToStartKeyRef = useRef(scrollToStartKey);
  const isSearchStartPending = useCallback(
    () => scrollToStartKey != null && committedScrollToStartKeyRef.current !== scrollToStartKey,
    [scrollToStartKey],
  );
  const searchStartPending = isSearchStartPending();
  const captureInitialHeights = !!onInitialEstimatedItemHeightsReady;
  // 推定高と実測高の端数が混在すると、再表示時に行の原点だけが1px動く。
  const snapPopupHeights = Platform.OS === "android" && !!initialScrollAlignment;
  const modelTransition = useMemo(() => {
    // 先頭移動を確定した直後は同じレス列の高さを再構築しない。
    const startingSearch = isSearchStartPending();
    const switchingMode = committedRetainedItemsResetKeyRef.current !== retainedItemsResetKey;
    return createThreadVirtualizedModelTransition({
      captureInitialHeights,
      data,
      estimatedItemHeight:
        snapPopupHeights && typeof estimatedItemHeight === "number"
          ? PixelRatio.roundToNearestPixel(estimatedItemHeight)
          : estimatedItemHeight,
      getItemFixedHeightAdjustment,
      getItemLayoutCacheKey,
      initialEstimatedItemHeights,
      itemLayoutCacheKeys,
      keyExtractor,
      logicalOffset: physicalOffsetRef.current + correctionDebtRef.current,
      preserveMeasuredAnchor: initialLoadNotifiedRef.current && !switchingMode,
      switchingMode,
      refreshViewportAnchor: startingSearch || switchingMode ? null : refreshViewportAnchorRef.current,
      previousReadBoundaryAnchor:
        !startingSearch && !switchingMode && !scrollActiveRef.current && !continuousProgrammaticScrollRef.current
          ? readBoundaryAnchorRef.current
          : undefined,
      readBoundaryAnchor: resolveReadBoundaryMeasurement(readBoundaryAnchor, measuredReadBoundaryRef.current),
      viewportHeight: viewportHeightRef.current,
      previousModel: committedModelRef.current,
    });
  }, [
    captureInitialHeights,
    snapPopupHeights,
    data,
    estimatedItemHeight,
    getItemFixedHeightAdjustment,
    getItemLayoutCacheKey,
    initialEstimatedItemHeights,
    initialLoadNotifiedRef,
    itemLayoutCacheKeys,
    keyExtractor,
    readBoundaryAnchor,
    retainedItemsResetKey,
    isSearchStartPending,
  ]);
  const model = modelTransition.model;
  const prepareItemHeight = useMemo(() => {
    if (!getPreparedItemHeight) return () => undefined;
    if (!snapPopupHeights) return createPreparedHeightReader(data, getPreparedItemHeight);
    return createPreparedHeightReader(data, (item, index) => {
      const height = getPreparedItemHeight(item, index);
      return height === undefined ? undefined : PixelRatio.roundToNearestPixel(height);
    });
  }, [data, getPreparedItemHeight, snapPopupHeights]);
  const modelRef = useRef(model);

  /** 初期位置の表示が安定してから、高さ列を保存側へ渡す。 */
  useEffect(() => {
    if (!initialPositionTransitionsReady || !onInitialEstimatedItemHeightsReady || model.length === 0) return;
    if (modelTransition.initialHeights) onInitialEstimatedItemHeightsReady(modelTransition.initialHeights);
  }, [initialPositionTransitionsReady, model, modelTransition.initialHeights, onInitialEstimatedItemHeightsReady]);

  /** settled後の追従も含め、末尾要求が現在の一覧を所有しているか返す。 */
  const isContentEndNavigationActive = useCallback(() => {
    const state = getResponseEndState();
    return state.requestId !== null && (state.status === "seeking" || state.status === "settled");
  }, [getResponseEndState]);

  const getLogicalOffset = useCallback(() => physicalOffsetRef.current + correctionDebtRef.current, []);

  /**
   * native通知と連続する命令座標を同じ時系列へ記録し、先読み方向と距離を更新する。
   * @param nextOffset スクロール位置または連続命令の移動先。
   * @param nextTime 位置を取得した時刻。ミリ秒単位。
   * @param autoSpeed 自走中の設定速度。通知の遅延や合流をフリックと誤認しないように使う。
   */
  const observeScrollMotion = useCallback(
    (nextOffset: number, nextTime: number, autoSpeed?: number) => {
      const previousMotion = scrollMotionRef.current;
      const continuous = Boolean(continuousProgrammaticScrollRef.current);
      const velocity =
        autoSpeed === undefined
          ? getVirtualizedScrollVelocity(previousMotion, nextOffset, nextTime, continuous)
          : autoSpeed / 1000;
      scrollMotionRef.current = { offset: nextOffset, time: nextTime, velocity };
      const previousFastDirection =
        Math.abs(previousMotion.velocity) >= FAST_BODY_PREPARATION_VELOCITY ? Math.sign(previousMotion.velocity) : 0;
      const fastDirection = Math.abs(velocity) >= FAST_BODY_PREPARATION_VELOCITY ? Math.sign(velocity) : 0;
      if (
        Platform.OS === "android" &&
        scrollActiveRef.current &&
        !continuous &&
        previousFastDirection !== fastDirection
      ) {
        setPreparationRevision((revision) => revision + 1);
      }
      if (Platform.OS === "android") {
        mediaPriorities.navigation = continuousProgrammaticScrollRef.current === "navigation";
        // 最初のつまみ移動や長いフレーム直後は速度が0でも、表示範囲が丸ごと入れ替わる。
        const viewport = viewportHeightRef.current;
        const jumpsViewport =
          mediaPriorities.navigation && viewport > 0 && Math.abs(nextOffset - previousMotion.offset) >= viewport;
        observeFastMediaMotion(velocity, jumpsViewport);
      }
    },
    [mediaPriorities, observeFastMediaMotion],
  );

  const { emitViewableItems, getMediaRange } = useThreadViewableItems(data, onVisibleRangeChanged, mayRenderItemMedia);

  const updateVisibleRange = useCallback(() => {
    const resetRetainedItems = retainedItemsResetPendingRef.current;
    retainedItemsResetPendingRef.current = false;
    const currentModel = modelRef.current;
    const viewportHeight = viewportHeightRef.current;
    if (currentModel.length === 0 || viewportHeight <= 0) {
      requestedRangeRef.current = EMPTY_RANGE;
      requestedMediaRangeRef.current = EMPTY_RANGE;
      setVisibleRange(EMPTY_RANGE);
      setMediaActiveRange(EMPTY_RANGE);
      mediaPriorities.update(EMPTY_RANGE);
      setRetainedItemKeys([]);
      emitViewableItems(EMPTY_RANGE);
      return;
    }
    // 配置付き連続移動では、旧native座標で新しい移動先の描画窓を巻き戻さない。
    const logicalOffset =
      continuousProgrammaticScrollRef.current && nativeRebasePendingRef.current
        ? nativeRebaseOffsetRef.current + correctionDebtRef.current
        : getLogicalOffset();
    const adaptiveDistance = getAdaptiveVirtualizedDrawDistance(
      drawDistance,
      viewportHeight,
      scrollMotionRef.current.velocity,
      Platform.OS === "android" ? { offset: logicalOffset, contentHeight: currentModel.totalHeight } : undefined,
    );
    const ranges = calculateVirtualizedRenderRange({
      beforeItemLimit: 56,
      drawDistance,
      drawDistanceAfter: adaptiveDistance.after,
      drawDistanceBefore: adaptiveDistance.before,
      indexAtOffset: (offset) => currentModel.indexAtOffset(offset),
      itemCount: currentModel.length,
      logicalOffset,
      maxRenderedItems: MAX_RENDERED_ITEMS,
      viewportHeight,
    });
    const minimumReserve = getThreadVirtualizedWindowMinimumReserve(
      drawDistance,
      viewportHeight,
      adaptiveDistance,
      Platform.OS === "android" && continuousProgrammaticScrollRef.current === "autoScroll"
        ? scrollMotionRef.current.velocity
        : 0,
    );
    const nextRange = resolveVirtualizedWindowRange({
      currentRange: visibleRangeRef.current,
      direction: adaptiveDistance.direction,
      getItemEndOffset: (index) => currentModel.offsetForIndex(index) + (currentModel.heights[index] ?? 0),
      getItemStartOffset: (index) => currentModel.offsetForIndex(index),
      itemCount: currentModel.length,
      logicalOffset,
      minimumReserve,
      nextRange: ranges.rendered,
      viewportHeight,
    });
    const modelId = getThreadLayoutAuditModelId(currentModel);
    const canPrepareDuringScroll =
      Platform.OS === "android" &&
      loadedRef.current &&
      (continuousProgrammaticScrollRef.current === "autoScroll" ||
        (scrollActiveRef.current && !continuousProgrammaticScrollRef.current)) &&
      !prioritizeJumpMountRef.current &&
      !anchorRequestRef.current &&
      !endpointJumpRenderRef.current &&
      committedModelRef.current === currentModel;
    const needsPreparation =
      canPrepareDuringScroll &&
      needsVirtualizedPreparation({
        laidOutRange: laidOutCoverageRef.current?.getLaidOutRange(ranges.visible, modelId) ?? null,
        direction: adaptiveDistance.direction,
        logicalOffset,
        viewportHeight,
        minimumReserve,
        minimumOppositeReserve: viewportHeight,
        itemCount: currentModel.length,
        getItemStartOffset: (index) => currentModel.offsetForIndex(index),
        getItemEndOffset: (index) => currentModel.offsetForIndex(index) + (currentModel.heights[index] ?? 0),
      });
    const previousPreparation = preparationRequestRef.current;
    if (
      needsPreparation &&
      (previousPreparation.modelId !== modelId ||
        previousPreparation.direction !== adaptiveDistance.direction ||
        !areRangesEqual(previousPreparation.range, ranges.visible))
    ) {
      preparationRequestRef.current = { range: ranges.visible, direction: adaptiveDistance.direction, modelId };
      setPreparationRevision((revision) => revision + 1);
    } else if (!needsPreparation && previousPreparation.modelId === modelId) {
      previousPreparation.range = EMPTY_RANGE;
    }
    const firstVisibleIndex = ranges.visible.start;
    const previousBodyPreparation = longBodyPreparationRef.current;
    if (
      previousBodyPreparation.step >= 0 &&
      (previousBodyPreparation.modelId !== modelId || previousBodyPreparation.index !== firstVisibleIndex)
    ) {
      previousBodyPreparation.step = -1;
    }
    const velocity = scrollMotionRef.current.velocity;
    if (canPrepareDuringScroll && velocity >= FAST_BODY_PREPARATION_VELOCITY) {
      const index = firstVisibleIndex;
      const item = data[index];
      if (
        item !== undefined &&
        (currentModel.heights[index] ?? 0) > viewportHeight &&
        (mayRenderItemBodyInChunks?.(item) ?? true) &&
        (getItemMountCost?.(item, index) ?? 0) > 1
      ) {
        // 同じ長文内を進む間はセル範囲が変わらない。本文の先読みだけを半画面ごとに進める。
        const step = Math.floor((logicalOffset - currentModel.offsetForIndex(index)) / Math.max(1, viewportHeight / 2));
        if (longBodyPreparationRef.current.step < step) {
          longBodyPreparationRef.current = { modelId, index, step };
          setPreparationRevision((revision) => revision + 1);
        }
      }
    }
    if (canPrepareDuringScroll) {
      // 同じ配置窓を使い続けていても、長文の末尾が反転で入る距離に近づいたら更新する。
      const index = currentModel.indexAtOffset(getReverseBodyPreparationOffset(logicalOffset, viewportHeight));
      const previous = reverseBodyPreparationRef.current;
      if (index !== previous.index || modelId !== previous.modelId) {
        reverseBodyPreparationRef.current = { index, modelId };
        const item = data[index];
        if (
          index < firstVisibleIndex &&
          item !== undefined &&
          (mayRenderItemBodyInChunks?.(item) ?? true) &&
          (getItemMountCost?.(item, index) ?? 0) > 1
        ) {
          setPreparationRevision((revision) => revision + 1);
        }
      }
    }
    // 手動・自動スクロール中は画像もレスの配置範囲に合わせる。加速や反転で進行方向の
    // 余白が不足すると nextRange が更新される。画面内の取得優先度は毎回更新する。
    // ポップアップは独自の可視行通知で画像を管理するため、一覧側の画像範囲を更新しない。
    const nextMediaActiveRange = mayRenderItemMedia
      ? getMediaRange(canPrepareDuringScroll ? nextRange : ranges.rendered)
      : EMPTY_RANGE;
    const nextMediaPriorityRange = mayRenderItemMedia ? getMediaRange(ranges.visible) : EMPTY_RANGE;
    if (
      !anchorRequestRef.current &&
      !endpointJumpRenderRef.current &&
      (resetRetainedItems || !areRangesEqual(visibleRangeRef.current, nextRange))
    ) {
      const visibleItemKeys: string[] = [];
      for (let index = ranges.visible.start; index <= ranges.visible.end; index += 1) {
        const key = currentModel.getItemKey(index);
        if (key !== undefined) visibleItemKeys.push(key);
      }
      setRetainedItemKeys((current) => {
        if (visibleItemKeys.length === 0) return current;
        const validCurrent = resetRetainedItems ? [] : current.filter((key) => currentModel.indexForItemKey(key) >= 0);
        const next = updateRetainedItemKeys(
          validCurrent,
          visibleItemKeys,
          (key) => {
            const index = currentModel.indexForItemKey(key);
            return index < 0 ? undefined : currentModel.heights[index];
          },
          viewportHeight *
            (continuousProgrammaticScrollRef.current
              ? CONTINUOUS_RETAINED_ITEM_VIEWPORT_BUDGET
              : RETAINED_ITEM_VIEWPORT_BUDGET),
          continuousProgrammaticScrollRef.current ? CONTINUOUS_RETAINED_ITEM_LIMIT : RETAINED_ITEM_LIMIT,
        );
        return current.length === next.length && current.every((key, index) => key === next[index]) ? current : next;
      });
    }
    if (!areRangesEqual(requestedRangeRef.current, nextRange)) {
      requestedRangeRef.current = nextRange;
      setVisibleRange(nextRange);
    }
    if (!areRangesEqual(requestedMediaRangeRef.current, nextMediaActiveRange)) {
      requestedMediaRangeRef.current = nextMediaActiveRange;
      setMediaActiveRange(nextMediaActiveRange);
    }
    mediaPriorities.update(nextMediaPriorityRange);
    emitViewableItems(ranges.visible);
  }, [
    data,
    drawDistance,
    emitViewableItems,
    endpointJumpRenderRef,
    getItemMountCost,
    getLogicalOffset,
    getMediaRange,
    mediaPriorities,
    mayRenderItemBodyInChunks,
    mayRenderItemMedia,
  ]);

  /**
   * 実スクロール時は即時に、それ以外は次フレームに可視範囲を更新する。
   * @param fromScroll ネイティブのスクロール通知で呼ばれたか。
   */
  const scheduleVisibleRangeUpdate = useCallback(
    (fromScroll = false) => {
      // スクロール通知には次フレーム待ちを追加せず、レイアウト由来の更新だけをまとめる。
      if (fromScroll) {
        if (rangeFrameRef.current !== null) cancelAnimationFrame(rangeFrameRef.current);
        rangeFrameRef.current = null;
        if (isThreadLayoutTraceEnabled())
          traceThreadLayout("range-update-dispatch", { fromScroll: true, immediate: true, waitMs: 0 });
        updateVisibleRange();
        return;
      }
      if (rangeFrameRef.current !== null) return;
      const requestedAt = performance.now();
      rangeFrameRef.current = requestAnimationFrame(() => {
        rangeFrameRef.current = null;
        traceThreadLayout("range-update-dispatch", {
          fromScroll,
          immediate: false,
          waitMs: performance.now() - requestedAt,
        });
        updateVisibleRange();
      });
    },
    [updateVisibleRange],
  );

  const getLogicalContentHeight = useCallback(
    () =>
      Math.max(viewportHeightRef.current, modelRef.current.totalHeight + CONTENT_BOTTOM_PADDING) +
      footerHeightRef.current,
    [],
  );

  /** 現在モデルで最後のレス本文が画面下端へ揃う論理offsetを返す。 */
  const getResponseEndOffset = useCallback(
    () => Math.max(0, modelRef.current.totalHeight + CONTENT_BOTTOM_PADDING - viewportHeightRef.current),
    [],
  );

  /** 現在の実測値から、レス末尾と更新領域へnativeが到達できる範囲を返す。 */
  const getResponseEndGeometry = useCallback(() => {
    const currentModel = modelRef.current;
    const viewportHeight = viewportHeightRef.current;
    const offset = getResponseEndOffset();
    const firstVisibleIndex = currentModel.length > 0 ? currentModel.indexAtOffset(offset) : -1;
    const tailLayoutReady =
      firstVisibleIndex >= 0 &&
      currentModel.isRangeMeasured(firstVisibleIndex, currentModel.length - 1) &&
      currentModel.isRangeLayoutObserved(firstVisibleIndex, currentModel.length - 1);
    // 外寸のonLayoutは反映済みなので、フレーム待ちの本文・ヘッダー補正だけを待つ。
    const correctionPending =
      pendingBoundaryLayoutsRef.current.size > 0 || pendingItemContentCorrectionRef.current !== null;
    const navigationGeometry = measureResponseEndGeometry({
      correctionPending,
      footerHeight: footerHeightRef.current,
      logicalCorrection: correctionDebtRef.current,
      nativeContentHeight: nativeContentHeightRef.current,
      pullUpDistance: pullUpRefreshDistance,
      responseContentHeight: currentModel.totalHeight + CONTENT_BOTTOM_PADDING,
      tailLayoutReady,
      viewportHeight,
    });
    return { navigationGeometry, tailLayoutReady };
  }, [getResponseEndOffset, pullUpRefreshDistance]);

  /** 末尾追従の世代と、初回表示を解放できる実レイアウト状態を同じ瞬間から取得する。 */
  const getContentEndNavigationSnapshot = useCallback((): ThreadVirtualizedListContentEndNavigationSnapshot => {
    const { modelRevision, requestId, status, targetRevision } = getResponseEndState();
    const { navigationGeometry } = getResponseEndGeometry();
    return {
      geometryRevision: responseEndRevisionRef.current,
      layoutReady: navigationGeometry.layoutReady,
      modelRevision,
      requestId,
      status,
      targetRevision,
    };
  }, [getResponseEndGeometry, getResponseEndState]);

  /** レス本文末尾の寸法世代を進め、進行中の末尾到達確認を未完了へ戻す。 */
  const invalidateResponseEndGeometry = useCallback(() => {
    responseEndRevisionRef.current += 1;
    if (!isContentEndNavigationActive()) return;
    dispatchResponseEndEvent({
      modelRevision: getResponseEndState().modelRevision,
      type: "LAYOUT_INVALIDATED",
    });
  }, [dispatchResponseEndEvent, getResponseEndState, isContentEndNavigationActive]);

  /**
   * サイズ通知を優先し、補正解除前の高さを持つ遅延スクロール通知で実可動域を巻き戻さない。
   * @param height ネイティブが報告したコンテンツ全体の高さ。
   * @param fromScroll スクロール通知に付随した高さか。
   * @returns 実可動域の高さを更新したか。
   */
  const observeNativeContentHeight = useCallback(
    (height: number, fromScroll = false) => {
      // 初回のサイズ通知前だけスクロール通知を使う。以降はonContentSizeChangeが実寸を更新する。
      if (fromScroll && nativeContentHeightRef.current > 0) return false;
      if (!Number.isFinite(height) || height < 0 || Math.abs(nativeContentHeightRef.current - height) < 0.5) {
        return false;
      }
      nativeContentHeightRef.current = height;
      invalidateResponseEndGeometry();
      return true;
    },
    [invalidateResponseEndGeometry],
  );

  /**
   * onScroll以外のドラッグ終端も、nativeが実際に報告したoffsetとして記録する。
   * @param event ネイティブのスクロール・ドラッグ・慣性通知。
   */
  const observeNativeScrollOffset = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    physicalOffsetRef.current = event.nativeEvent.contentOffset.y;
    lastNativePhysicalOffsetRef.current = event.nativeEvent.contentOffset.y;
    nativeObservationFreshRef.current = true;
    nativeScrollRevisionRef.current += 1;
  }, []);

  /**
   * 明示移動後は、同じ実座標への命令を除き次のnativeスクロール通知まで観測値を古いものとして扱う。
   * @param physicalOffset ネイティブへ指示した物理座標。
   * @param rebase セル配置と同じcommitで移動するか。
   * @param stopsMomentum 移動と同時に慣性を停止するか。
   */
  const recordNativeOffsetCommand = useCallback(
    (physicalOffset: number, rebase = false, stopsMomentum = false) => {
      if (supportsNativeScrollCorrection) {
        const sequence = ++nativeCorrectionSequenceRef.current;
        // セル配置と同時に動かす絶対座標と、その取消だけをnativeへ渡す。
        if (rebase || nativeRebasePendingRef.current) {
          nativeRebaseOffsetRef.current = physicalOffset;
          setNativeCorrection({ sequence, rebase, offset: physicalOffset, stopsMomentum });
        }
        nativeRebasePendingRef.current = rebase;
      }
      nativeObservationFreshRef.current =
        nativeObservationFreshRef.current && Math.abs(lastNativePhysicalOffsetRef.current - physicalOffset) < 0.5;
    },
    [setNativeCorrection],
  );

  /** 自走先までのセルが現在の高さで配置済みなら、移動だけのために一覧を再描画しない。 */
  const canAdvanceAutoScroll = useCallback((offset: number, nativeRun = false) => {
    const current = modelRef.current;
    const measurement = committedMeasurementRef.current;
    const height = viewportHeightRef.current;
    const observed = lastNativePhysicalOffsetRef.current + correctionDebtRef.current;
    if (
      !loadedRef.current ||
      scrollActiveRef.current ||
      anchorRequestRef.current ||
      height <= 0 ||
      offset < observed ||
      // JSから一度に送る座標は1画面未満。Androidの連続移動は途中の全セルも下で確認する。
      (!nativeRun && offset - observed >= height) ||
      measurement?.model !== current
    )
      return false;

    const start = current.indexAtOffset(observed);
    const end = current.indexAtOffset(offset + height);
    if (layoutCommitFrameRef.current !== null || measurement.revision !== measuredLayoutRevisionRef.current) {
      // 先読み中のセルが移動先より下だけなら、可視範囲の配置は変わらない。
      const first = pendingLayoutStartRef.current;
      if (!Number.isFinite(first) || first <= end) return false;
    }
    return (
      current.isRangeMeasured(start, end) &&
      laidOutCoverageRef.current?.getLaidOutRange({ start, end }, getThreadLayoutAuditModelId(current)) != null
    );
  }, []);

  const canAdvanceNativeRun = useCallback(
    (offset: number) => canAdvanceAutoScroll(offset, true),
    [canAdvanceAutoScroll],
  );

  /**
   * 希望座標の観測とは別に、明示移動を移動先セルと同じnative配置へ渡せるようにする。
   * @param offset 移動先の論理座標。
   * @param animated アニメーションを使うか。
   * @param reflectBeforeNative ネイティブ応答前に表示範囲へ反映するか。
   * @param synchronizeLayout 対応端末でセル配置と同時に移動するか。
   * @param source 一覧のレイアウト補正なら、未適用のヘッダー高を配置処理へ引き継ぐ。
   */
  const scrollToLogicalOffset = useCallback(
    (
      offset: number,
      animated = false,
      reflectBeforeNative = true,
      synchronizeLayout = false,
      source: "navigation" | "layout" | "autoScroll" = "navigation",
    ) => {
      nativeAutoScroll.stop();
      if (source !== "layout") {
        modeSwitchPendingRef.current = false;
        // 明示移動を優先し、旧表示位置を基準にした補正は持ち越さない。
        for (const layout of pendingBoundaryLayoutsRef.current.values()) layout.applyLayout();
        pendingBoundaryLayoutsRef.current.clear();
        pendingItemContentCorrectionRef.current?.header?.applyLayout();
        pendingItemContentCorrectionRef.current = null;
      }
      const maximumOffset = Math.max(0, getLogicalContentHeight() - viewportHeightRef.current);
      const logicalOffset = Math.min(maximumOffset, Math.max(0, offset));
      const targetsContentStart = logicalOffset <= CONTENT_START_TOLERANCE;
      contentStartJumpPendingRef.current = targetsContentStart && animated;
      const resetsDebt =
        correctionDebtRef.current !== 0 && (targetsContentStart || logicalOffset < correctionDebtRef.current);
      if (resetsDebt) {
        // 補正済みの原点を越える移動は、物理offsetを0へ丸める前に原点を戻す。
        correctionDebtRef.current = 0;
        scheduleVisualCorrectionDebt(0, true);
      }
      const physicalOffset = Math.max(0, logicalOffset - correctionDebtRef.current);
      if (reflectBeforeNative) physicalOffsetRef.current = physicalOffset;
      const commitWithLayout =
        Platform.OS === "android" &&
        supportsNativeScrollCorrection &&
        !animated &&
        (synchronizeLayout ||
          resetsDebt ||
          (continuousProgrammaticScrollRef.current &&
            (source !== "autoScroll" || !canAdvanceAutoScroll(logicalOffset))));
      // 明示移動は旧フリックも同じ配置フレームで終了し、移動先を慣性に上書きさせない。
      recordNativeOffsetCommand(physicalOffset, commitWithLayout, synchronizeLayout || resetsDebt);
      webScrollCommand?.begin(physicalOffset, lastNativePhysicalOffsetRef.current, animated);
      if (commitWithLayout) {
        // nativeの命令だけが新しいセルのFabric配置を追い越すことを防ぐ。
        scheduleVisibleRangeUpdate(true);
      } else {
        scrollRef.current?.scrollTo({ y: physicalOffset, animated });
        if (reflectBeforeNative) scheduleVisibleRangeUpdate();
      }
    },
    [
      canAdvanceAutoScroll,
      nativeAutoScroll,
      getLogicalContentHeight,
      recordNativeOffsetCommand,
      scheduleVisibleRangeUpdate,
      scheduleVisualCorrectionDebt,
      scrollRef,
      webScrollCommand,
    ],
  );

  /** 先頭ジャンプ中に再び生じた高さ補正を破棄し、物理・論理座標をともに0へ揃える。 */
  const settleAtContentStart = useCallback(() => {
    if (!contentStartJumpPendingRef.current) return;
    contentStartJumpPendingRef.current = false;
    correctionDebtRef.current = 0;
    scheduleVisualCorrectionDebt(0, true);
    physicalOffsetRef.current = 0;
    recordNativeOffsetCommand(0);
    webScrollCommand?.begin(0, lastNativePhysicalOffsetRef.current);
    scrollRef.current?.scrollTo({ y: 0, animated: false });
    scheduleVisibleRangeUpdate();
    scheduleEndpointJumpRenderExpansion();
  }, [
    webScrollCommand,
    recordNativeOffsetCommand,
    scheduleEndpointJumpRenderExpansion,
    scheduleVisibleRangeUpdate,
    scheduleVisualCorrectionDebt,
    scrollRef,
  ]);

  /**
   * 先頭命令のnative応答を監視し、先行する移動命令より後で物理・論理座標を0へ確定する。
   * @param animated アニメーションを使うか。
   * @param reflectBeforeNative ネイティブ応答前に表示範囲を更新するか。
   */
  const scrollToContentStart = useCallback(
    (animated = false, reflectBeforeNative = true) => {
      scrollToLogicalOffset(0, animated, reflectBeforeNative);
      contentStartJumpPendingRef.current = true;
    },
    [scrollToLogicalOffset],
  );

  /** 末尾追従の効果を、確定したScrollViewと親画面へ接続する。 */
  useLayoutEffect(() => {
    responseEndController.setHandlers({
      onStateChange(state) {
        // 末尾追従のないモデル更新では、確認済みの実座標を無効化しない。
        // 同じ位置への再送はAndroidでonScrollが届かず、検索復帰を繰り返す原因になる。
        if (isContentEndNavigationActive()) nativeObservationFreshRef.current = state.nativeObservationFresh;
        onContentEndNavigationSnapshotChange?.(getContentEndNavigationSnapshot());
        if (
          state.status === "settled" &&
          state.owner !== null &&
          isExplicitEndpointJumpOwner(state.owner) &&
          !continuousProgrammaticScrollRef.current
        ) {
          scheduleEndpointJumpRenderExpansion();
        }
      },
      onEffect(effect) {
        if (effect.type === "SCROLL_TO_END") {
          if (isExplicitEndpointJumpOwner(effect.owner) && !continuousProgrammaticScrollRef.current) {
            retargetEndpointJumpRender(effect.offset);
          }
          // nativeの応答を待つ間は末尾セルを先に配置し、既読位置は実スクロールで更新する。
          forceLayoutRevision((current) => current + 1);
          scrollToLogicalOffset(effect.offset, false, false, true);
        } else if (
          isExplicitEndpointJumpOwner(effect.owner) &&
          effect.outcome !== "settled" &&
          effect.reason !== "superseded"
        ) {
          // 要求の交代時はscrollToEndが新しい描画範囲を設定済み。
          cancelEndpointJumpRender();
        }
      },
      onTerminal(effect) {
        const footerSettle = pullUpFooterSettleRef.current;
        if (footerSettle?.requestId === effect.requestId) {
          pullUpFooterSettleRef.current = null;
          footerSettle.resolve(effect.outcome === "settled");
        }
        onContentEndStateChange?.(effect);
      },
    });
  }, [
    cancelEndpointJumpRender,
    getContentEndNavigationSnapshot,
    isContentEndNavigationActive,
    onContentEndNavigationSnapshotChange,
    onContentEndStateChange,
    responseEndController,
    retargetEndpointJumpRender,
    scheduleEndpointJumpRenderExpansion,
    scrollToLogicalOffset,
  ]);

  useLayoutEffect(
    () => () => {
      clearResponseEndTimers();
      pullUpFooterSettleRef.current?.resolve(false);
      pullUpFooterSettleRef.current = null;
    },
    [clearResponseEndTimers],
  );

  /**
   * ドラッグ・慣性・スクロール通知の物理offsetを論理座標へ変換し、末尾追従へ渡す。
   * @param physicalOffset ネイティブが実際に報告したY座標。
   */
  const publishNativeScrollPosition = useCallback(
    (physicalOffset: number) => {
      // 要求開始時は直前に保存した実座標を渡す。追従中だけ状態機械にも個々の観測を届ける。
      if (!isContentEndNavigationActive()) return;
      dispatchResponseEndEvent({
        modelRevision: getResponseEndState().modelRevision,
        nativeOffset: Math.max(0, physicalOffset + correctionDebtRef.current),
        nativeScrollRevision: nativeScrollRevisionRef.current,
        type: "NATIVE_SCROLL",
      });
    },
    [dispatchResponseEndEvent, getResponseEndState, isContentEndNavigationActive],
  );

  /** 最新レイアウトと確認済みnative位置を、現在の末尾要求へ反映する。 */
  const updateResponseEndNavigationLayout = useCallback(() => {
    const { navigationGeometry } = getResponseEndGeometry();
    dispatchResponseEndEvent({
      geometry: navigationGeometry,
      modelRevision: getResponseEndState().modelRevision,
      nativeObservationFresh: nativeObservationFreshRef.current,
      nativeOffset: Math.max(0, lastNativePhysicalOffsetRef.current + correctionDebtRef.current),
      nativeScrollRevision: nativeScrollRevisionRef.current,
      type: "LAYOUT_CHANGED",
    });
  }, [dispatchResponseEndEvent, getResponseEndGeometry, getResponseEndState]);

  /**
   * 明示操作の理由を付け、進行中またはsettled中の末尾要求を必ず終端通知する。
   * @param reason 中断の理由。
   * @param expectedRequestId 指定時はこのIDの要求だけを中断する。
   */
  const interruptContentEndNavigation = useCallback(
    (reason: ResponseEndNavigationInterruptionReason, expectedRequestId?: number) => {
      if (expectedRequestId === undefined) refreshViewportAnchorRef.current = null;
      const state = getResponseEndState();
      if (state.requestId === null || (state.status !== "seeking" && state.status !== "settled")) return;
      if (expectedRequestId !== undefined && state.requestId !== expectedRequestId) return;
      traceThreadLayout("content-end-interrupt", {
        requestId: state.requestId,
        statusSeeking: state.status === "seeking",
      });
      dispatchResponseEndEvent({ reason, requestId: state.requestId, type: "USER_INTERRUPT" });
    },
    [dispatchResponseEndEvent, getResponseEndState],
  );

  /**
   * 一覧の最新レイアウトとネイティブ座標を同じ時点で読む。
   * @param request 復元対象のレスと項目内位置。
   * @returns 目標offsetと、到達判定に使う観測値。
   */
  const observeAnchorSettlement = useCallback(
    (request: ThreadVirtualizedListAnchorRequest) => {
      const currentModel = modelRef.current;
      const target = resolveThreadVirtualizedAnchorRequest(currentModel, request);
      const maximumOffset = Math.max(0, getLogicalContentHeight() - viewportHeightRef.current);
      const expectedOffset = Math.min(maximumOffset, Math.max(0, target.offset));
      const correctionPending = layoutCommitFrameRef.current !== null;
      const actualOffset = Math.max(0, lastNativePhysicalOffsetRef.current + correctionDebtRef.current);
      return {
        targetOffset: target.offset,
        observation: {
          actualOffset,
          correctionPending,
          expectedOffset,
          nativeObservationFresh: nativeObservationFreshRef.current,
          nativeScrollRevision: nativeScrollRevisionRef.current,
          targetLayoutReady: target.targetLayoutReady,
          viewportReady:
            viewportHeightRef.current > 0 && viewportRevisionRef.current >= request.minimumViewportRevision,
        },
      };
    },
    [getLogicalContentHeight],
  );

  /**
   * 末尾追従を止めて、Fabricのセル配置と同時にアンカーへ移す。
   * @param offset 目標の論理offset。
   */
  const applyAnchorOffset = useCallback(
    (offset: number) => {
      interruptContentEndNavigation("anchor-request");
      scrollActiveRef.current = false;
      scrollToLogicalOffset(offset, false, true, true);
    },
    [interruptContentEndNavigation, scrollToLogicalOffset],
  );

  const {
    cancelAnchorSettlementFrame,
    checkAnchorSettlement,
    interruptAnchorRequest,
    invalidateAnchorSettlement,
    scheduleAnchorSettlement,
    suspendAnchorOnUserScroll,
  } = useThreadAnchorSettlement({
    anchorRequestRef,
    applyOffset: applyAnchorOffset,
    observe: observeAnchorSettlement,
    onAnchorInterrupted,
    onAnchorSettled,
  });

  /** 全platformの利用者スクロール開始時に、自動移動の所有権を同じ順序で停止する。 */
  const popupFocusRef = useRef({ index: initialScrollIndex, alignment: initialScrollAlignment, interrupted: false });
  const beginUserScroll = useCallback(() => {
    popupFocusRef.current.interrupted = true;
    nativeAutoScroll.finish();
    modeSwitchPendingRef.current = false;
    prioritizeJumpMountRef.current = false;
    continuousProgrammaticScrollRef.current = false;
    scrollMotionRef.current = { offset: physicalOffsetRef.current, time: 0, velocity: 0 };
    traceThreadLayout("gesture-begin", {
      correctionDebt: correctionDebtRef.current,
      physicalOffset: physicalOffsetRef.current,
    });
    interruptContentEndNavigation("user-drag");
    cancelEndpointJumpRender();
    suspendAnchorOnUserScroll();
    contentStartJumpPendingRef.current = false;
    scrollActiveRef.current = true;
  }, [cancelEndpointJumpRender, interruptContentEndNavigation, nativeAutoScroll, suspendAnchorOnUserScroll]);

  /** 現在のレス本文末尾と、引っ張り更新に利用できるレイアウト状態を返す。 */
  const getResponseEndSnapshot = useCallback((): PullUpResponseEndSnapshot => {
    const currentModel = modelRef.current;
    const { modelRevision } = getResponseEndState();
    const { navigationGeometry, tailLayoutReady } = getResponseEndGeometry();
    const geometry = resolvePullUpResponseEndGeometry(navigationGeometry);
    traceThreadLayout("pull-up-end-snapshot", {
      offset: geometry.offset,
      maximumOffset: geometry.maximumOffset,
      ready: geometry.pullUpReady,
      tailLayoutReady,
      correctionPending: navigationGeometry.correctionPending,
      nativeContentHeight: nativeContentHeightRef.current,
      viewportHeight: viewportHeightRef.current,
      footerHeight: footerHeightRef.current,
      totalHeight: currentModel.totalHeight,
      correctionDebt: correctionDebtRef.current,
      modelRevision,
    });
    return createPullUpResponseEndSnapshot({
      geometry,
      itemCount: currentModel.length,
      modelRevision,
    });
  }, [getResponseEndGeometry, getResponseEndState]);

  /** 末尾を越えた分だけ戻す。セル再配置と慣性停止を同じ描画フレームにまとめる。 */
  const restorePullUpFooter = useCallback(() => {
    if (
      anchorRequestRef.current ||
      continuousProgrammaticScrollRef.current ||
      getResponseEndState().status === "seeking"
    )
      return false;
    const end = getResponseEndOffset();
    const actual = lastNativePhysicalOffsetRef.current + correctionDebtRef.current;
    // 別の移動命令が先に出ていれば、遅いnative通知でその移動を取り消さない。
    if (Math.min(actual, getLogicalOffset()) <= end + PULL_UP_RESPONSE_END_TOLERANCE) return false;
    // 収納には本文末尾への到達だけが必要。更新距離分の可動域が揃うまで待たない。
    const { navigationGeometry } = getResponseEndGeometry();
    if (!resolvePullUpResponseEndGeometry(navigationGeometry).responseEndReachable) return true;
    itemPositionTransitionSuppressionRef.current = true;
    scrollToLogicalOffset(end, false, false, true, "layout");
    return true;
  }, [getLogicalOffset, getResponseEndGeometry, getResponseEndOffset, getResponseEndState, scrollToLogicalOffset]);

  const reconcileCorrectionDebt = useCallback(() => {
    const debt = correctionDebtRef.current;
    if (Math.abs(debt) < 0.5) return;
    const visualDebt = correctionDebtVisualRef.current;
    const maximumOffset = Math.max(0, getLogicalContentHeight() - viewportHeightRef.current);
    const rebasedOffset = resolveUserScrollCorrectionRebaseOffset(physicalOffsetRef.current, visualDebt, maximumOffset);
    traceThreadLayout("correction-reconcile", {
      debt,
      logicalOffset: getLogicalOffset(),
      physicalOffset: physicalOffsetRef.current,
      rebasedOffset,
      visualDebt,
    });
    correctionDebtRef.current = 0;
    scheduleVisualCorrectionDebt(0, true);
    physicalOffsetRef.current = rebasedOffset;
    // セルの補正解除と同じReact commitをnativeで受け、描画直前に原点を移す。
    recordNativeOffsetCommand(rebasedOffset, true);
    webScrollCommand?.begin(rebasedOffset, lastNativePhysicalOffsetRef.current);
    if (!supportsNativeScrollCorrection) scrollRef.current?.scrollTo({ y: rebasedOffset, animated: false });
    scheduleVisibleRangeUpdate();
  }, [
    getLogicalContentHeight,
    getLogicalOffset,
    webScrollCommand,
    recordNativeOffsetCommand,
    scheduleVisibleRangeUpdate,
    scheduleVisualCorrectionDebt,
    scrollRef,
    correctionDebtVisualRef,
  ]);

  /** 親の共通gesture終端から、Web・慣性event欠落を含む高さ補正を一度だけ確定する。 */
  const finishUserScroll = useCallback(() => {
    traceThreadLayout("gesture-finish", {
      correctionDebt: correctionDebtRef.current,
      physicalOffset: physicalOffsetRef.current,
      visualDebt: correctionDebtVisualRef.current,
    });
    scrollActiveRef.current = false;
    if (!continuousProgrammaticScrollRef.current) {
      if (Math.abs(scrollMotionRef.current.velocity) >= FAST_BODY_PREPARATION_VELOCITY)
        setPreparationRevision((revision) => revision + 1);
      scrollMotionRef.current = { offset: physicalOffsetRef.current, time: 0, velocity: 0 };
    }
    scheduleVisibleRangeUpdate();
    reconcileCorrectionDebt();
  }, [reconcileCorrectionDebt, correctionDebtVisualRef, scheduleVisibleRangeUpdate]);

  const ignoreHistorySwipe = useContext(IgnoreHistorySwipeContext);
  const { composedScrollGesture, cancelCompetingTouchGesture } = useThreadScrollGesture({
    simultaneousGesture,
    onScrollTouchStart,
    onScrollTouchRelease,
    onScrollTouchCancel,
    ignoreHistorySwipe,
  });

  /** 更新中に保持している画面下端の、現在の高さモデル上での座標を求める。 */
  const getRefreshViewportOffset = useCallback(
    () =>
      resolveRefreshViewportOffset(
        modelRef.current,
        readBoundaryAnchorRef.current,
        refreshViewportAnchorRef.current,
        viewportHeightRef.current,
      ),
    [],
  );

  /** 既読線の実測高を、レス本体のonLayoutと独立して下端の座標へ反映する。 */
  const reportReadBoundaryHeight = useCallback(
    (marker: ReadBoundaryAnchor) => {
      if (
        !Number.isFinite(marker.height) ||
        marker.height <= 0 ||
        !matchesReadBoundary(readBoundaryAnchorRef.current, marker)
      )
        return false;
      if (measuredReadBoundaryRef.current?.height === marker.height) return true;
      const previousOffset = getRefreshViewportOffset();
      measuredReadBoundaryRef.current = marker;
      readBoundaryAnchorRef.current = marker;
      const nextOffset = getRefreshViewportOffset();
      if (previousOffset !== null && nextOffset !== null && nextOffset !== previousOffset) {
        correctionDebtRef.current += nextOffset - previousOffset;
        itemPositionTransitionSuppressionRef.current = true;
        scheduleVisualCorrectionDebt(correctionDebtRef.current, true);
        scheduleMeasuredLayoutCommitRef.current();
      }
      traceThreadLayout("read-boundary-measured", {
        itemKey: marker.itemKey,
        edge: marker.edge,
        height: marker.height,
        previousOffset,
        nextOffset,
      });
      return true;
    },
    [getRefreshViewportOffset, scheduleVisualCorrectionDebt],
  );

  /** 現在画面内の既読線だけを補正基準にし、ジャンプ中は指定先を優先する。 */
  const getVisibleReadBoundary = useCallback(() => {
    if (!loadedRef.current || anchorRequestRef.current || isContentEndNavigationActive()) return null;
    return resolveVisibleReadBoundary(
      modelRef.current,
      readBoundaryAnchorRef.current,
      getLogicalOffset(),
      viewportHeightRef.current,
    );
  }, [getLogicalOffset, isContentEndNavigationActive]);

  /**
   * 本文とセル外寸のonLayout順序に依存せず、同じ実測commitでヘッダー差分を補正する。
   * @param itemKey セルの項目キー。
   * @param previousOffset 変更前の本文開始位置。
   * @param nextOffset 変更後の本文開始位置。
   * @param previousContentHeight 変更前の本文の高さ。
   * @param applyLayout 補正と同時に本文位置を適用する処理。
   */
  const preserveVisibleItemContentPosition = useCallback(
    (
      itemKey: string,
      previousOffset: number,
      nextOffset: number,
      previousContentHeight: number,
      applyLayout?: CommitResponseLayout,
    ) => {
      if (!loadedRef.current || anchorRequestRef.current || isContentEndNavigationActive()) return applyLayout?.();
      if (![previousOffset, nextOffset, previousContentHeight].every(Number.isFinite) || previousContentHeight <= 0)
        return applyLayout?.();
      const delta = nextOffset - previousOffset;
      if (delta === 0) return applyLayout?.();
      const currentModel = modelRef.current;
      const index = currentModel.indexForItemKey(itemKey);
      if (index < 0) return applyLayout?.();
      const refreshAnchor = refreshViewportAnchorRef.current;
      const boundary = refreshAnchor
        ? { index: currentModel.indexForItemKey(refreshAnchor.itemKey), includeItem: true }
        : getVisibleReadBoundary();
      if (boundary) {
        if (index > boundary.index || (index === boundary.index && !boundary.includeItem)) return applyLayout?.();
        if (applyLayout) {
          // コールバックは確定済みの寸法との差を伝えるので、同じレスの未適用通知は最新値に置き換える。
          pendingBoundaryLayoutsRef.current.set(itemKey, { delta, applyLayout });
          scheduleMeasuredLayoutCommitRef.current();
          return;
        }
        // 本文通知だけの場合は外寸の実測が差分を反映する。
        return;
      }
      const pending = pendingItemContentCorrectionRef.current;
      if (pending && pending.itemKey !== itemKey) return applyLayout?.();
      const offsetWithinItem = getLogicalOffset() + (pending?.bodyDelta ?? 0) - currentModel.offsetForIndex(index);
      if (offsetWithinItem < previousOffset || offsetWithinItem >= previousOffset + previousContentHeight)
        return applyLayout?.();
      pendingItemContentCorrectionRef.current = {
        itemKey,
        bodyDelta: (pending?.bodyDelta ?? 0) + (applyLayout ? 0 : delta),
        header: applyLayout ? { delta, applyLayout } : pending?.header,
      };
      scheduleMeasuredLayoutCommitRef.current();
    },
    [getLogicalOffset, getVisibleReadBoundary, isContentEndNavigationActive],
  );

  /** レス末尾への移動を発行し、引っ張り更新では旧モデルでの到達確認を返す。 */
  const requestContentEnd = useCallback(
    (owner: ResponseEndNavigationOwner, resolvePullUpFooter?: (settled: boolean) => void) => {
      refreshViewportAnchorRef.current = null;
      continuousProgrammaticScrollRef.current =
        owner === "scrollbar" && Platform.OS === "android" && supportsNativeScrollCorrection ? "navigation" : false;
      if (continuousProgrammaticScrollRef.current) prioritizeJumpMountRef.current = false;
      const requestId = nextResponseEndRequestId();
      if (resolvePullUpFooter) {
        pullUpFooterSettleRef.current?.resolve(false);
        pullUpFooterSettleRef.current = { requestId, resolve: resolvePullUpFooter };
      }
      const { navigationGeometry } = getResponseEndGeometry();
      traceThreadLayout("content-end-request", {
        endOffset: navigationGeometry.endOffset,
        maximumOffset: navigationGeometry.maximumOffset,
        layoutReady: navigationGeometry.layoutReady,
        correctionPending: navigationGeometry.correctionPending,
        initialRestore: owner === "initial-restore",
        requestId,
      });
      // バーの終端ではドラッグの配置窓を維持し、離指だけ別の即時移動へ切り替えない。
      if (isExplicitEndpointJumpOwner(owner) && !continuousProgrammaticScrollRef.current)
        beginEndpointJumpRender(navigationGeometry.endOffset);
      else cancelEndpointJumpRender();
      dispatchResponseEndEvent({
        geometry: navigationGeometry,
        modelRevision: getResponseEndState().modelRevision,
        nativeObservationFresh: nativeObservationFreshRef.current,
        nativeOffset: Math.max(0, lastNativePhysicalOffsetRef.current + correctionDebtRef.current),
        nativeScrollRevision: nativeScrollRevisionRef.current,
        owner,
        requestId,
        type: "REQUEST",
      });
      return requestId;
    },
    [
      beginEndpointJumpRender,
      cancelEndpointJumpRender,
      dispatchResponseEndEvent,
      getResponseEndGeometry,
      getResponseEndState,
      nextResponseEndRequestId,
    ],
  );

  useImperativeHandle(
    forwardedRef,
    () => ({
      listId,
      prepareScrollTarget(position) {
        if (Platform.OS !== "android" || !supportsNativeScrollCorrection || !getPreparedItemHeight) return;
        prepareVirtualizedScrollTarget(
          modelRef.current,
          position,
          viewportHeightRef.current,
          prepareItemHeight,
          MAX_RENDERED_ITEMS,
        );
      },
      finishUserScroll,
      restorePullUpFooter,
      preserveVisibleItemContentPosition,
      reportReadBoundaryHeight,
      getContentEndNavigationSnapshot,
      getIndexAtOffset(offset) {
        return Math.max(0, modelRef.current.indexAtOffset(offset));
      },
      getIndexForItemKey(key) {
        return modelRef.current.indexForItemKey(key);
      },
      getLayout(index) {
        const currentModel = modelRef.current;
        const height = currentModel.heights[index];
        if (height === undefined) return undefined;
        return { x: 0, y: currentModel.offsetForIndex(index), width: 0, height };
      },
      getResponseEndSnapshot,
      getResponseEndOffset,
      advanceNativeAutoScroll(speed, time, offset, endOffset) {
        if (nativeRebasePendingRef.current || !supportsNativeScrollCorrection) {
          nativeAutoScroll.stop();
          return false;
        }
        if (!nativeAutoScroll.advance(speed, time, offset, endOffset, correctionDebtRef.current, canAdvanceNativeRun))
          return false;
        if (continuousProgrammaticScrollRef.current !== "autoScroll") {
          prioritizeJumpMountRef.current = false;
          interruptContentEndNavigation("navigation");
          cancelEndpointJumpRender();
          continuousProgrammaticScrollRef.current = "autoScroll";
        }
        observeScrollMotion(offset, performance.now(), speed);
        return true;
      },
      getResponseScrollPosition() {
        return { offset: getLogicalOffset(), endOffset: getResponseEndOffset() };
      },
      finishAutoScroll() {
        nativeAutoScroll.finish();
        if (!continuousProgrammaticScrollRef.current || scrollActiveRef.current) return;
        // 停止時に配置範囲が変わらなくても、サムネイルの描画キャッシュを解除する。
        if (Platform.OS === "android" && continuousProgrammaticScrollRef.current === "autoScroll") {
          setPreparationRevision((revision) => revision + 1);
        }
        continuousProgrammaticScrollRef.current = false;
        finishUserScroll();
      },
      getScrollbarMetrics() {
        const currentModel = modelRef.current;
        const viewportHeight = viewportHeightRef.current;
        const scrollOffset = Math.max(0, getLogicalOffset());
        const metrics = {
          contentHeight: Math.max(viewportHeight, currentModel.totalHeight + CONTENT_BOTTOM_PADDING),
          scrollOffset,
          totalCount: currentModel.length,
          viewportHeight,
        };
        const getIndex = (offset: number) => (currentModel.length > 0 ? currentModel.indexAtOffset(offset) : 0);
        const centerVisibleIndex = getThreadScrollbarViewportCenterIndex(metrics, getIndex, (index) => {
          const height = currentModel.heights[index];
          return height === undefined ? undefined : { y: currentModel.offsetForIndex(index), height };
        });
        return {
          ...metrics,
          centerVisibleIndex: centerVisibleIndex ?? undefined,
          firstVisibleIndex: getIndex(scrollOffset),
          lastVisibleIndex: getIndex(scrollOffset + viewportHeight),
        };
      },
      getScrollAnchor() {
        const currentModel = modelRef.current;
        if (currentModel.length === 0) return null;
        const offset = Math.max(0, getLogicalOffset());
        const anchoredOffset = Math.min(offset, Math.max(0, currentModel.totalHeight - 0.5));
        const index = currentModel.indexAtOffset(anchoredOffset);
        return {
          index,
          itemKey: currentModel.getItemKey(index) ?? String(index),
          offset,
          offsetWithinItem: Math.max(0, anchoredOffset - currentModel.offsetForIndex(index)),
        };
      },
      getViewportRevision() {
        return viewportRevisionRef.current;
      },
      interruptAnchorRequest,
      interruptContentEndRequest: interruptContentEndNavigation,
      isContentReady(index) {
        const contentKey = modelRef.current.getCacheKey(index);
        return contentKey !== undefined && contentReadyCacheKeysRef.current.has(contentKey);
      },
      isContentEndNavigationPending() {
        return getResponseEndState().status === "seeking";
      },
      isLayoutMeasured(index) {
        return modelRef.current.isRangeMeasured(index, index);
      },
      recomputeViewableItems: updateVisibleRange,
      scrollToEnd: requestContentEnd,
      settlePullUpRefresh() {
        return new Promise<boolean>((resolve) => requestContentEnd("pull-up-recovery", resolve));
      },
      preserveViewportEndOnRefresh() {
        if (!loadedRef.current || scrollActiveRef.current || anchorRequestRef.current) return;
        const offset = getLogicalOffset();
        const viewportHeight = viewportHeightRef.current;
        const anchor = captureRefreshViewportAnchor(
          modelRef.current,
          readBoundaryAnchorRef.current,
          offset,
          viewportHeight,
        );
        refreshViewportAnchorRef.current = anchor;
        traceThreadLayout("refresh-viewport-anchor", { itemKey: anchor?.itemKey ?? "", offset, viewportHeight });
      },
      scrollToStart({ animated = false, continuous = false } = {}) {
        const commitWithLayout = continuous && Platform.OS === "android" && supportsNativeScrollCorrection && !animated;
        continuousProgrammaticScrollRef.current = commitWithLayout ? "navigation" : false;
        scrollMotionRef.current = { offset: physicalOffsetRef.current, time: 0, velocity: 0 };
        interruptContentEndNavigation("navigation");
        if (commitWithLayout) {
          // 離指時も直前のドラッグ命令と同じ経路を使い、即時ジャンプとの追越しを防ぐ。
          prioritizeJumpMountRef.current = false;
          cancelEndpointJumpRender();
        } else beginEndpointJumpRender(0);
        scrollToContentStart(animated, commitWithLayout);
        if (
          lastNativePhysicalOffsetRef.current <= CONTENT_START_TOLERANCE &&
          (!commitWithLayout || nativeObservationFreshRef.current)
        )
          settleAtContentStart();
      },
      scrollToIndex({ index, animated = false, continuous = false, viewPosition = 0, viewOffset = 0 }) {
        prioritizeJumpMountRef.current = !continuous;
        continuousProgrammaticScrollRef.current = continuous ? "navigation" : false;
        interruptContentEndNavigation("navigation");
        cancelEndpointJumpRender();
        const currentModel = modelRef.current;
        if (index < 0 || index >= currentModel.length) return Promise.reject(new Error("index out of bounds"));
        const height = currentModel.heights[index] ?? DEFAULT_ITEM_HEIGHT;
        const offset =
          currentModel.offsetForIndex(index) - (viewportHeightRef.current - height) * viewPosition - viewOffset;
        if (continuous) observeScrollMotion(Math.max(0, offset), performance.now());
        else scrollMotionRef.current = { offset: physicalOffsetRef.current, time: 0, velocity: 0 };
        scrollToLogicalOffset(offset, animated, true, !!initialScrollAlignment);
        return Promise.resolve();
      },
      scrollToOffset({ offset, animated = false, continuous = false, source }) {
        prioritizeJumpMountRef.current = !continuous;
        continuousProgrammaticScrollRef.current = continuous ? (source ?? "navigation") : false;
        interruptContentEndNavigation("navigation");
        cancelEndpointJumpRender();
        if (continuous) observeScrollMotion(Math.max(0, offset), performance.now());
        else scrollMotionRef.current = { offset: physicalOffsetRef.current, time: 0, velocity: 0 };
        scrollToLogicalOffset(offset, animated, true, false, source);
      },
      cancelCompetingTouchGesture,
      stopScrollbarMomentum,
    }),
    [
      listId,
      beginEndpointJumpRender,
      nativeAutoScroll,
      canAdvanceNativeRun,
      getPreparedItemHeight,
      prepareItemHeight,
      initialScrollAlignment,
      cancelCompetingTouchGesture,
      cancelEndpointJumpRender,
      contentReadyCacheKeysRef,
      interruptAnchorRequest,
      getLogicalOffset,
      finishUserScroll,
      restorePullUpFooter,
      preserveVisibleItemContentPosition,
      reportReadBoundaryHeight,
      getContentEndNavigationSnapshot,
      getResponseEndOffset,
      getResponseEndSnapshot,
      interruptContentEndNavigation,
      getResponseEndState,
      observeScrollMotion,
      requestContentEnd,
      scrollToContentStart,
      scrollToLogicalOffset,
      settleAtContentStart,
      stopScrollbarMomentum,
      updateVisibleRange,
    ],
  );

  /**
   * ネイティブのスクロール通知を、セルの高さ補正を含む論理座標へ変換する。
   * @param event ネイティブの位置通知。
   * @returns 親へ転送するスクロール通知。補正不要なら元の通知。
   */
  const adjustScrollEvent = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const logicalCorrection = correctionDebtRef.current;
      if (Math.abs(logicalCorrection) < 0.5) return event;
      const logicalOffset = event.nativeEvent.contentOffset.y + logicalCorrection;
      return {
        ...event,
        nativeEvent: {
          ...event.nativeEvent,
          contentOffset: { ...event.nativeEvent.contentOffset, y: logicalOffset },
          contentSize: { ...event.nativeEvent.contentSize, height: getLogicalContentHeight() },
        },
      } as NativeSyntheticEvent<NativeScrollEvent>;
    },
    [getLogicalContentHeight],
  );

  /**
   * native側の実コンテンツ高を保存し、最新末尾へ届く前のclampを到達扱いしない。
   * @param width ネイティブが報告したコンテンツの幅。
   * @param height ネイティブが報告したコンテンツの高さ。
   */
  const handleNativeContentSizeChange = useCallback(
    (width: number, height: number) => {
      const changed = observeNativeContentHeight(height);
      onContentSizeChange?.(width, getLogicalContentHeight());
      if (!changed) {
        if (isContentEndNavigationActive()) updateResponseEndNavigationLayout();
        return;
      }
      invalidateAnchorSettlement();
      if (isContentEndNavigationActive()) updateResponseEndNavigationLayout();
    },
    [
      getLogicalContentHeight,
      invalidateAnchorSettlement,
      isContentEndNavigationActive,
      observeNativeContentHeight,
      onContentSizeChange,
      updateResponseEndNavigationLayout,
    ],
  );

  /**
   * ネイティブの位置を記録し、描画窓と末尾・アンカーの追従を更新する。
   * @param event ユーザー操作または移動命令によるスクロール通知。
   */
  const handleScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const nextOffset = event.nativeEvent.contentOffset.y;
      const usesCommandMotion =
        Platform.OS === "android" && supportsNativeScrollCorrection && continuousProgrammaticScrollRef.current;
      // 配置中の旧native座標は、つまみが命令した移動の逆転や減速として扱わない。
      if (!usesCommandMotion) {
        const nativeTimestamp =
          Platform.OS === "android"
            ? (event.nativeEvent as NativeScrollEvent & { timestamp?: number }).timestamp
            : undefined;
        const nextTime = nativeTimestamp ?? (Number.isFinite(event.timeStamp) ? event.timeStamp : performance.now());
        observeScrollMotion(nextOffset, nextTime);
      }
      // Webでは移動終了時に最終座標が再通知される。同じ位置の通知で自動スクロールを止めない。
      if (
        webScrollCommand?.observe(nextOffset) === false &&
        nextOffset !== lastNativePhysicalOffsetRef.current &&
        !scrollActiveRef.current
      ) {
        beginUserScroll();
        onWebUserScrollStart?.();
      }
      const contentHeightChanged = observeNativeContentHeight(event.nativeEvent.contentSize.height, true);
      observeNativeScrollOffset(event);
      publishNativeScrollPosition(event.nativeEvent.contentOffset.y);
      if (nextOffset <= CONTENT_START_TOLERANCE) {
        if (contentStartJumpPendingRef.current) {
          settleAtContentStart();
        } else if (initialScrollAlignment && scrollActiveRef.current && correctionDebtRef.current !== 0) {
          // 途中から開いた一覧では先行行の実測差分が正でも、先頭のレスを画面外に残さない。
          correctionDebtRef.current = 0;
          scheduleVisualCorrectionDebt(0, true);
        } else if (
          Platform.OS === "android" &&
          supportsNativeScrollCorrection &&
          loadedRef.current &&
          scrollActiveRef.current &&
          !continuousProgrammaticScrollRef.current &&
          !anchorRequestRef.current &&
          correctionDebtRef.current < 0 &&
          nextOffset + correctionDebtRef.current < 0
        ) {
          // native位置が先頭に達した後も負の補正を残すと、1レス目が押し下がる。
          // 先頭へ到達した通知と同じcommitでセル位置を戻す。追加のscrollToは不要。
          correctionDebtRef.current = 0;
          scheduleVisualCorrectionDebt(0, true);
        }
      }
      // 配置付き連続移動は発行時に描画窓を更新済み。実座標は位置通知と終端判定に使う。
      if (!usesCommandMotion || !nativeRebasePendingRef.current) scheduleVisibleRangeUpdate(true);
      scheduleAnchorSettlement();
      if (contentHeightChanged && isContentEndNavigationActive()) updateResponseEndNavigationLayout();
      onScroll?.(adjustScrollEvent(event));
    },
    [
      adjustScrollEvent,
      beginUserScroll,
      initialScrollAlignment,
      isContentEndNavigationActive,
      observeNativeContentHeight,
      observeNativeScrollOffset,
      observeScrollMotion,
      onScroll,
      onWebUserScrollStart,
      publishNativeScrollPosition,
      scheduleAnchorSettlement,
      scheduleVisibleRangeUpdate,
      scheduleVisualCorrectionDebt,
      settleAtContentStart,
      updateResponseEndNavigationLayout,
      webScrollCommand,
    ],
  );

  /** Webのwheelを利用者操作として先に通知し、残っている末尾追従要求を同じ操作で止める。 */
  const handleWebUserScroll = useCallback(() => {
    if (!webScrollCommand) return;
    webScrollCommand.clear();
    beginUserScroll();
    onWebUserScrollStart?.();
  }, [beginUserScroll, onWebUserScrollStart, webScrollCommand]);

  /** 同じフレームに届いた複数セルの実測結果を、1回の再描画と寸法通知へまとめる。 */
  const scheduleMeasuredLayoutCommit = useCallback(
    (firstChangedIndex = 0) => {
      // 境界や本文内の位置補正では既定値の0を使い、画面全体の配置を待つ。
      pendingLayoutStartRef.current = Math.min(pendingLayoutStartRef.current, firstChangedIndex);
      if (layoutCommitFrameRef.current !== null) return;
      const commit = () => {
        layoutCommitFrameRef.current = null;
        scheduleInitialReadiness();
        const boundaryLayouts = [...pendingBoundaryLayoutsRef.current.entries()];
        pendingBoundaryLayoutsRef.current.clear();
        const refreshOffsetBefore = getRefreshViewportOffset();
        const boundary = refreshOffsetBefore === null ? getVisibleReadBoundary() : null;
        let boundaryDelta = 0;
        for (const [itemKey, layout] of boundaryLayouts) {
          if (!layout.applyLayout()) continue;
          const index = modelRef.current.indexForItemKey(itemKey);
          const height = modelRef.current.heights[index];
          if (height === undefined) continue;
          modelRef.current.update(index, height + layout.delta);
          if (boundary && (index < boundary.index || (index === boundary.index && boundary.includeItem)))
            boundaryDelta += layout.delta;
        }
        if (boundaryDelta !== 0) {
          correctionDebtRef.current += boundaryDelta;
          itemPositionTransitionSuppressionRef.current = true;
        }
        const contentCorrection = pendingItemContentCorrectionRef.current;
        pendingItemContentCorrectionRef.current = null;
        const header = contentCorrection?.header;
        const headerDelta = header?.applyLayout() ? header.delta : 0;
        if (contentCorrection && headerDelta !== 0) {
          const currentModel = modelRef.current;
          const index = currentModel.indexForItemKey(contentCorrection.itemKey);
          const height = currentModel.heights[index];
          if (height !== undefined) {
            // 保持していたヘッダーの実測差分を外寸にも同時反映し、後続セルも先に動かさない。
            currentModel.update(index, height + headerDelta);
          }
        }
        if (
          refreshOffsetBefore === null &&
          contentCorrection &&
          modelRef.current.indexForItemKey(contentCorrection.itemKey) >= 0 &&
          !anchorRequestRef.current &&
          !isContentEndNavigationActive()
        ) {
          correctionDebtRef.current += contentCorrection.bodyDelta + headerDelta;
          itemPositionTransitionSuppressionRef.current = true;
        }
        if (refreshOffsetBefore !== null) {
          correctionDebtRef.current += (getRefreshViewportOffset() ?? refreshOffsetBefore) - refreshOffsetBefore;
          itemPositionTransitionSuppressionRef.current = true;
        }
        traceThreadLayout("layout-commit", {
          correctionDebt: correctionDebtRef.current,
          physicalOffset: physicalOffsetRef.current,
          refreshOffset: getRefreshViewportOffset(),
          scrollActive: scrollActiveRef.current,
          visualDebt: correctionDebtVisualRef.current,
        });
        const visualDelta = correctionDebtRef.current - correctionDebtVisualTargetRef.current;
        scheduleVisualCorrectionDebt(
          correctionDebtRef.current,
          boundaryLayouts.length > 0 ||
            contentCorrection !== null ||
            !initialPositionTransitionsReadyRef.current ||
            scrollActiveRef.current ||
            shouldApplyVisualCorrectionImmediately(visualDelta),
        );
        const committedMeasurement = committedMeasurementRef.current;
        // 次の移動で実測高がすでに描画へ入っている場合は、寸法通知だけを行う。
        const measurementAlreadyRendered =
          (scrollActiveRef.current || continuousProgrammaticScrollRef.current) &&
          boundaryLayouts.length === 0 &&
          contentCorrection === null &&
          refreshOffsetBefore === null &&
          committedMeasurement?.model === modelRef.current &&
          committedMeasurement.revision === measuredLayoutRevisionRef.current;
        if (!measurementAlreadyRendered) forceLayoutRevision((current) => current + 1);
        invalidateResponseEndGeometry();
        if (isContentEndNavigationActive()) updateResponseEndNavigationLayout();
        updateVisibleRange();
        onContentSizeChange?.(0, getLogicalContentHeight());
        onResponseContentSizeChange?.(modelRef.current.totalHeight + CONTENT_BOTTOM_PADDING);
        invalidateAnchorSettlement();
      };
      // 初回の外寸通知を同じJS処理の末尾でまとめ、次の描画フレームまで補正を持ち越さない。
      if (Platform.OS === "android" && initialScrollAlignment && !initialLoadNotifiedRef.current) {
        layoutCommitFrameRef.current = "microtask";
        queueMicrotask(() => {
          if (layoutCommitFrameRef.current === "microtask") commit();
        });
      } else layoutCommitFrameRef.current = requestAnimationFrame(commit);
    },
    [
      initialScrollAlignment,
      initialLoadNotifiedRef,
      getLogicalContentHeight,
      getRefreshViewportOffset,
      getVisibleReadBoundary,
      invalidateAnchorSettlement,
      invalidateResponseEndGeometry,
      isContentEndNavigationActive,
      onContentSizeChange,
      onResponseContentSizeChange,
      scheduleInitialReadiness,
      scheduleVisualCorrectionDebt,
      updateVisibleRange,
      updateResponseEndNavigationLayout,
      correctionDebtVisualRef,
      correctionDebtVisualTargetRef,
      initialPositionTransitionsReadyRef,
    ],
  );

  scheduleMeasuredLayoutCommitRef.current = scheduleMeasuredLayoutCommit;

  /**
   * セルの実測高を保存し、表示位置を維持するための補正を予約する。
   * @param event レイアウトの計測結果。
   * @param itemKey 計測対象セルの表示キー。
   * @param measuredCacheKey セルを描画した時点の高さキャッシュキー。
   */
  const handleItemLayout = useCallback(
    (itemKey: string, measuredCacheKey: string, event: ItemLayoutMeasurement) => {
      const rawHeight = event.nativeEvent.layout.height;
      // 同じピクセル高の小数誤差を別の実測高として保存すると、位置補正が往復し続ける。
      const measuredHeight = Platform.OS === "android" ? PixelRatio.roundToNearestPixel(rawHeight) : rawHeight;
      if (!Number.isFinite(measuredHeight) || measuredHeight <= 0) return;
      const currentModel = modelRef.current;
      const currentIndex = currentModel.indexForItemKey(itemKey);
      if (currentIndex < 0 || currentModel.getCacheKey(currentIndex) !== measuredCacheKey) return;
      const previousHeight = currentModel.heights[currentIndex] ?? 0;
      const wasMeasured = currentModel.isRangeMeasured(currentIndex, currentIndex);
      const wasLayoutObserved = currentModel.isRangeLayoutObserved(currentIndex, currentIndex);
      const traceEnabled = isThreadLayoutTraceEnabled();
      if (
        previousHeight === measuredHeight &&
        wasMeasured &&
        wasLayoutObserved &&
        currentModel.getStableHeight(currentIndex) === measuredHeight &&
        !traceEnabled
      ) {
        if (contentReadyCacheKeysRef.current.has(measuredCacheKey)) onItemLayoutMeasured?.(currentIndex);
        return;
      }
      rememberMeasuredHeight(measuredCacheKey, measuredHeight);
      measuredLayoutRevisionRef.current += 1;
      // 本文補正のcommit前にセルが縮んでも、隣のレスへアンカーを取り違えて二重補正しない。
      const pendingContentCorrection = pendingItemContentCorrectionRef.current;
      const pendingAnchorIndex = pendingContentCorrection
        ? currentModel.indexForItemKey(pendingContentCorrection.itemKey)
        : -1;
      const refreshOffsetBefore = getRefreshViewportOffset();
      const boundary = refreshOffsetBefore === null ? getVisibleReadBoundary() : null;
      const anchorIndex = boundary
        ? boundary.index + (boundary.includeItem ? 1 : 0)
        : pendingAnchorIndex >= 0
          ? pendingAnchorIndex
          : currentModel.indexAtOffset(getLogicalOffset() + 1);
      const delta = currentModel.update(currentIndex, measuredHeight);
      if (!wasLayoutObserved) scheduleInitialReadiness();
      if (contentReadyCacheKeysRef.current.has(measuredCacheKey)) onItemLayoutMeasured?.(currentIndex);
      if (traceEnabled) {
        traceThreadLayout("item-layout", {
          modelId: getThreadLayoutAuditModelId(currentModel),
          itemCount: currentModel.length,
          anchorIndex,
          currentIndex,
          delta,
          itemKey: currentModel.getItemKey(currentIndex) ?? "",
          logicalOffset: getLogicalOffset(),
          measuredHeight,
          previousHeight,
          wasMeasured,
          scrollActive: scrollActiveRef.current,
        });
      }
      if (delta === 0) {
        if (!wasMeasured || !wasLayoutObserved) {
          invalidateResponseEndGeometry();
          invalidateAnchorSettlement();
          if (isContentEndNavigationActive()) updateResponseEndNavigationLayout();
        }
        return;
      }
      // 外寸は既にnativeで変わっている。後続セルだけを補間すると停止直後に本文が重なる。
      itemPositionTransitionSuppressionRef.current = true;
      invalidateResponseEndGeometry();
      // 末尾を開く初回は最終行の下端を固定する。可視行の実測差分も行の配置側で吸収し、
      // 内容高の変更とネイティブの再スクロールが別フレームに分かれるのを防ぐ。
      const pinPopupEnd =
        Platform.OS === "android" &&
        initialScrollAlignment === "end" &&
        !initialLoadNotifiedRef.current &&
        !scrollActiveRef.current &&
        currentModel.totalHeight - Math.max(0, delta) > viewportHeightRef.current * 2;
      const correction =
        refreshOffsetBefore === null
          ? pinPopupEnd || currentIndex < anchorIndex
            ? delta
            : 0
          : (getRefreshViewportOffset() ?? refreshOffsetBefore) - refreshOffsetBefore;
      if (correction !== 0) {
        const nextDebt = correctionDebtRef.current + correction;
        correctionDebtRef.current = nextDebt;
        // 操作中もmodel.updateと同じReactバッチで確定する。RAF待ちでは別stateの再描画に未補正のtopが出る。
        scheduleVisualCorrectionDebt(nextDebt, true);
      }
      scheduleMeasuredLayoutCommit(correction === 0 ? currentIndex : 0);
    },
    [
      contentReadyCacheKeysRef,
      initialScrollAlignment,
      initialLoadNotifiedRef,
      getLogicalOffset,
      getRefreshViewportOffset,
      getVisibleReadBoundary,
      invalidateAnchorSettlement,
      invalidateResponseEndGeometry,
      isContentEndNavigationActive,
      onItemLayoutMeasured,
      scheduleInitialReadiness,
      scheduleMeasuredLayoutCommit,
      scheduleVisualCorrectionDebt,
      updateResponseEndNavigationLayout,
    ],
  );

  /**
   * 初回表示に必要なセルの本文準備完了を、セルの再配置とは独立して記録する。
   * @param itemKey 本文準備が完了したセルの表示キー。
   * @param contentKey セルを描画した時点の高さキャッシュキー。
   */
  const handleItemContentReady = useCallback(
    (itemKey: string, contentKey: string) => {
      const currentModel = modelRef.current;
      const currentIndex = currentModel.indexForItemKey(itemKey);
      if (currentIndex < 0 || currentModel.getCacheKey(currentIndex) !== contentKey) return;
      contentReadyCacheKeysRef.current.add(contentKey);
      scheduleInitialReadiness();
      if (currentModel.isRangeMeasured(currentIndex, currentIndex)) {
        onItemLayoutMeasured?.(currentIndex);
      }
    },
    [contentReadyCacheKeysRef, onItemLayoutMeasured, scheduleInitialReadiness],
  );

  /**
   * 保存レスと既読境界の相対位置から、実測を待たず初回の論理offsetを返す。
   * @param currentModel 初期表示時点の高さモデル。
   * @returns 既読境界の相対位置を引き継いだ論理offset。
   */
  const getInitialLogicalOffset = useCallback(
    (currentModel: HeightIndex<T>) => {
      if (currentModel.length === 0) return 0;
      const targetIndex = Math.min(currentModel.length - 1, Math.max(0, initialScrollIndex ?? 0));
      if (initialScrollAlignment) {
        const viewport = viewportHeightRef.current;
        if (initialScrollAlignment === "end" && targetIndex === currentModel.length - 1) {
          return Math.max(0, currentModel.totalHeight - viewport);
        }
        const height = currentModel.heights[targetIndex] ?? 0;
        const position = getInitialItemViewPosition(initialScrollAlignment, height, viewport);
        if (Platform.OS === "android") {
          // 中央の半ピクセルを常に同じ側へ寄せる。大きな累積座標から引いた後では丸めが反転する。
          const density = PixelRatio.get();
          const start = Math.round(currentModel.offsetForIndex(targetIndex) * density);
          const gap = Math.round(viewport * density) - Math.round(height * density);
          const inset = Math.round(gap * position);
          return Math.max(0, Math.min(currentModel.totalHeight - viewport, (start - inset) / density));
        }
        return Math.max(
          0,
          Math.min(
            currentModel.totalHeight - viewport,
            currentModel.offsetForIndex(targetIndex) - (viewport - height) * position,
          ),
        );
      }
      const referenceIndex =
        initialScrollReferenceIndex === undefined ||
        initialScrollReferenceIndex < 0 ||
        initialScrollReferenceIndex >= currentModel.length
          ? -1
          : initialScrollReferenceIndex;
      return resolveInitialReadLogicalOffset(
        currentModel.offsetForIndex(targetIndex),
        initialScrollOffsetWithinItem,
        referenceIndex < 0 ? null : currentModel.offsetForIndex(referenceIndex),
        referenceIndex < 0 ? null : (initialScrollReferenceViewportOffset ?? null),
      );
    },
    [
      initialScrollIndex,
      initialScrollAlignment,
      initialScrollOffsetWithinItem,
      initialScrollReferenceIndex,
      initialScrollReferenceViewportOffset,
    ],
  );

  /** 初回可視範囲の外寸と、スクロール補正が未反映かを返す。 */
  const readInitialLayout = useCallback(
    (range: VirtualizedRenderRange) => ({
      atStart: range.start === 0 && getLogicalOffset() === 0,
      revision: measuredLayoutRevisionRef.current,
      observed: modelRef.current.isRangeLayoutObserved(range.start, range.end),
      correctionPending:
        layoutCommitFrameRef.current !== null ||
        pendingBoundaryLayoutsRef.current.size > 0 ||
        pendingItemContentCorrectionRef.current !== null,
    }),
    [getLogicalOffset],
  );

  /** viewportと初期データが別commitで届いても、初期位置の確定を一度だけ実行する。 */
  const loadInitialPosition = useCallback(() => {
    const currentModel = modelRef.current;
    if (loadedRef.current || viewportHeightRef.current <= 0 || currentModel.length === 0) return;
    const initialLogicalOffset = getInitialLogicalOffset(currentModel);
    scrollToLogicalOffset(initialLogicalOffset, false, true, !!initialScrollAlignment);
    loadedRef.current = true;
    traceThreadLayout("initial-position-load", {
      initialLogicalOffset,
      itemCount: currentModel.length,
      totalHeight: currentModel.totalHeight,
    });
    beginInitialLoad(readInitialLayout);
  }, [beginInitialLoad, getInitialLogicalOffset, initialScrollAlignment, readInitialLayout, scrollToLogicalOffset]);

  /**
   * ビューポートの寸法変更を、高さ計算と位置復元へ反映する。
   * @param event 一覧全体のレイアウト計測結果。
   */
  const handleLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const observedViewportHeight = event.nativeEvent.layout.height;
      const nextViewportHeight = resolveVirtualizedViewportHeight(viewportHeightRef.current, observedViewportHeight);
      // 画面切替中の一時的な0高は、確定済みの可視範囲と画像取得範囲を消さない。
      if (nextViewportHeight === viewportHeightRef.current && observedViewportHeight !== nextViewportHeight) return;
      const viewportChanged = Math.abs(viewportHeightRef.current - nextViewportHeight) >= 0.5;
      if (viewportChanged) {
        refreshViewportAnchorRef.current = null;
        invalidateResponseEndGeometry();
      }
      // モーダルの見出し実測で高さだけ変わると、同じ先読み範囲のままonScrollが来ない。
      // 実寸で可視行と仮表示の解除範囲を再計算する。
      if (viewportChanged && initialScrollAlignment) forceLayoutRevision((revision) => revision + 1);
      viewportHeightRef.current = nextViewportHeight;
      viewportRevisionRef.current += 1;
      loadInitialPosition();
      if (viewportChanged && isContentEndNavigationActive()) updateResponseEndNavigationLayout();
      updateVisibleRange();
      invalidateAnchorSettlement();
    },
    [
      invalidateAnchorSettlement,
      invalidateResponseEndGeometry,
      isContentEndNavigationActive,
      initialScrollAlignment,
      loadInitialPosition,
      updateResponseEndNavigationLayout,
      updateVisibleRange,
    ],
  );

  /** 非同期処理から未commitのpropsを参照しないよう、アンカー要求をlayout commitに同期する。 */
  useLayoutEffect(() => {
    anchorRequestRef.current = anchorRequest;
    onContentEndNavigationSnapshotChange?.(getContentEndNavigationSnapshot());
  }, [anchorRequest, getContentEndNavigationSnapshot, onContentEndNavigationSnapshotChange]);

  useLayoutEffect(() => {
    const modelChanged = committedModelRef.current !== model;
    const retainedItemsReset = committedRetainedItemsResetKeyRef.current !== retainedItemsResetKey;
    if (retainedItemsReset) retainedItemsResetPendingRef.current = true;
    const currentReadBoundary = resolveReadBoundaryMeasurement(readBoundaryAnchor, measuredReadBoundaryRef.current);
    // 描画準備とcommitの間にドラッグや計測が届いた場合は、確定時点のアンカーと実測値を使う。
    const canPreserveAnchor = modelChanged && !retainedItemsReset && !searchStartPending;
    const refreshOffset = canPreserveAnchor
      ? resolveRefreshViewportOffset(
          model,
          currentReadBoundary,
          refreshViewportAnchorRef.current,
          viewportHeightRef.current,
        )
      : null;
    const readBoundaryOffset =
      canPreserveAnchor &&
      !scrollActiveRef.current &&
      !continuousProgrammaticScrollRef.current &&
      refreshOffset === null
        ? resolveReadBoundaryTransitionOffset(
            committedModelRef.current,
            model,
            readBoundaryAnchorRef.current,
            currentReadBoundary,
            getLogicalOffset(),
            viewportHeightRef.current,
          )
        : null;
    const preparedLayoutAnchor = modelTransition.refreshOffset !== null || modelTransition.readBoundaryOffset !== null;
    const anchorOffset =
      refreshOffset ?? readBoundaryOffset ?? (preparedLayoutAnchor ? null : modelTransition.anchorOffset);
    if (modelChanged) {
      traceThreadLayout("height-model-build", {
        modelId: getThreadLayoutAuditModelId(model),
        durationMs: Math.round(modelTransition.buildDurationMs * 10) / 10,
        itemCount: model.length,
        totalHeight: model.totalHeight,
        refreshOffset,
        readBoundaryOffset,
      });
      invalidateResponseEndGeometry();
    }
    if (modelChanged && contentReadyCacheKeysRef.current.size > 0) {
      // 子のlayout effectで届いた新しい通知も含め、現在の表示条件に合うキーだけを引き継ぐ。
      contentReadyCacheKeysRef.current = model.retainReadyKeys(contentReadyCacheKeysRef.current);
    }
    modelRef.current = model;
    if (currentReadBoundary !== measuredReadBoundaryRef.current) measuredReadBoundaryRef.current = undefined;
    readBoundaryAnchorRef.current = currentReadBoundary;
    if (retainedItemsReset || (modelChanged && refreshOffset === null)) {
      refreshViewportAnchorRef.current = null;
    }
    if (modelChanged) {
      dispatchResponseEndEvent({ modelRevision: getResponseEndState().modelRevision + 1, type: "MODEL_CHANGED" });
    }
    const initialPositionPending = !loadedRef.current && model.length > 0;
    loadInitialPosition();
    if (model.length === 0) interruptContentEndNavigation("content-empty");
    if (anchorRequest) {
      interruptContentEndNavigation("anchor-request");
      if (modelChanged) setRetainedItemKeys([]);
      invalidateAnchorSettlement();
      checkAnchorSettlement();
    } else if (searchStartPending) {
      interruptContentEndNavigation("navigation");
      cancelEndpointJumpRender();
      continuousProgrammaticScrollRef.current = false;
      prioritizeJumpMountRef.current = false;
      scrollActiveRef.current = false;
      scrollMotionRef.current = { offset: 0, time: 0, velocity: 0 };
      invalidateAnchorSettlement();
      setRetainedItemKeys([]);
      // 検索結果のセル配置と同じFabric commitで先頭へ移す。
      scrollToLogicalOffset(0, false, true, true);
    } else {
      invalidateAnchorSettlement();
      if (
        modelChanged &&
        !initialPositionPending &&
        !isContentEndNavigationActive() &&
        anchorOffset !== null &&
        Math.abs(getLogicalOffset() - anchorOffset) >= 0.5
      ) {
        const layoutCorrection = refreshOffset !== null || readBoundaryOffset !== null;
        scrollToLogicalOffset(
          anchorOffset,
          false,
          true,
          retainedItemsReset || layoutCorrection,
          layoutCorrection ? "layout" : "navigation",
        );
      }
    }
    if (modelChanged) {
      modeSwitchPendingRef.current =
        retainedItemsReset && !initialPositionPending && !anchorRequest && !searchStartPending;
    }
    committedModelRef.current = model;
    committedRetainedItemsResetKeyRef.current = retainedItemsResetKey;
    committedScrollToStartKeyRef.current = scrollToStartKey;
    if (modelChanged) forceLayoutRevision((current) => current + 1);
    updateVisibleRange();
    if (!anchorRequest && isContentEndNavigationActive()) updateResponseEndNavigationLayout();
  }, [
    anchorRequest,
    cancelEndpointJumpRender,
    checkAnchorSettlement,
    contentReadyCacheKeysRef,
    dispatchResponseEndEvent,
    getLogicalOffset,
    getResponseEndState,
    invalidateAnchorSettlement,
    invalidateResponseEndGeometry,
    interruptContentEndNavigation,
    isContentEndNavigationActive,
    loadInitialPosition,
    model,
    modelTransition,
    readBoundaryAnchor,
    retainedItemsResetKey,
    scrollToStartKey,
    searchStartPending,
    scrollToLogicalOffset,
    updateVisibleRange,
    updateResponseEndNavigationLayout,
  ]);

  useEffect(() => {
    onContentSizeChange?.(0, getLogicalContentHeight());
    onResponseContentSizeChange?.(model.totalHeight + CONTENT_BOTTOM_PADDING);
  }, [getLogicalContentHeight, model, onContentSizeChange, onResponseContentSizeChange]);

  useEffect(
    () => () => {
      if (rangeFrameRef.current !== null) cancelAnimationFrame(rangeFrameRef.current);
      if (typeof layoutCommitFrameRef.current === "number") cancelAnimationFrame(layoutCommitFrameRef.current);
      layoutCommitFrameRef.current = null;
      webScrollCommand?.clear();
      cancelAnchorSettlementFrame();
    },
    [cancelAnchorSettlementFrame, webScrollCommand],
  );

  // dataの縮小・検索解除と同じcommitでも旧rangeを現在の範囲へ収め、一瞬の空白を作らない。
  // 連続命令中は旧native通知で窓を戻さず、同じcommitで適用する移動先のセルを選ぶ。
  const currentOffset =
    continuousProgrammaticScrollRef.current && nativeCorrection.rebase
      ? nativeCorrection.offset + correctionDebtRef.current
      : getLogicalOffset();
  const initialTargetIndex = model.length > 0 ? Math.min(model.length - 1, Math.max(0, initialScrollIndex ?? 0)) : -1;
  const popupFocus = popupFocusRef.current;
  const focusChanged = popupFocus.index !== initialScrollIndex || popupFocus.alignment !== initialScrollAlignment;
  const followingPopup =
    !!initialScrollAlignment && (focusChanged || !popupFocus.interrupted) && initialTargetIndex >= 0;
  // ポップアップは一律の推定高で末尾・途中の座標を決める前に、移動先の前後だけを見積もる。
  const preparingPopupTarget = followingPopup && (!loadedRef.current || focusChanged) && !!getPreparedItemHeight;
  if (preparingPopupTarget) {
    prepareVirtualizedScrollTarget(
      model,
      initialTargetIndex,
      viewportHeightRef.current,
      prepareItemHeight,
      MAX_RENDERED_ITEMS,
    );
  }
  const popupReady = usePopupInitialPosition(
    scrollRef,
    !!initialScrollAlignment,
    () => {
      if (
        !viewportRevisionRef.current ||
        layoutCommitFrameRef.current !== null ||
        Math.abs(correctionDebt - correctionDebtRef.current) > 0.5 ||
        model !== modelRef.current
      )
        return null;
      const logical = getInitialLogicalOffset(model);
      const height = viewportHeightRef.current;
      const visible = { start: model.indexAtOffset(logical), end: model.indexAtOffset(logical + height - 1) };
      if (
        !model.isRangeLayoutObserved(visible.start, visible.end) ||
        !laidOutCoverageRef.current?.getLaidOutRange(visible, getThreadLayoutAuditModelId(model))
      )
        return null;
      for (let index = visible.start; index <= visible.end; index++) {
        const key = model.getCacheKey(index);
        if (!key || !contentReadyCacheKeysRef.current.has(key)) return null;
      }
      return {
        offset: logical - correctionDebt,
        contentHeight: Math.max(height, getLogicalContentHeight() - correctionDebt),
        viewportHeight: height,
      };
    },
    onPositionTimeout,
  );
  // 同じツリー内の移動も初回と同じ座標で描く。旧位置の可視行を先に配置しない。
  const pendingInitialOffset =
    (!loadedRef.current && initialTargetIndex >= 0) || (followingPopup && (focusChanged || !popupReady))
      ? getInitialLogicalOffset(model)
      : null;
  // 最初の配置と同時に移動し、実測後の補正は通常の命令に任せる。
  // 同じScrollViewへ新しいcontentOffsetを渡すと手動スクロールが巻き戻るため、初回だけ保持する。
  const [popupMountOffset] = useState(() =>
    snapPopupHeights && pendingInitialOffset !== null
      ? { x: 0, y: PixelRatio.roundToNearestPixel(Math.max(0, pendingInitialOffset - correctionDebt)) }
      : undefined,
  );
  const isModelTransition = committedModelRef.current !== model;
  const usesAtomicCellPlacement = Platform.OS === "android" && supportsNativeScrollCorrection;
  // Fabricで直接配置するセルには、補間と旧Android用の高さ保持の変化を渡さない。
  const suppressItemPositionTransition =
    usesAtomicCellPlacement ||
    searchStartPending ||
    !initialPositionTransitionsReady ||
    scrollActiveRef.current ||
    isContentEndNavigationActive() ||
    (isModelTransition &&
      (modelTransition.refreshOffset !== null ||
        modelTransition.readBoundaryOffset !== null ||
        model.fixedHeightAdjustmentChangedFromPrevious)) ||
    itemPositionTransitionSuppressionRef.current;
  const isRetainedItemsResetTransition = committedRetainedItemsResetKeyRef.current !== retainedItemsResetKey;
  const requestedAnchorOffset = anchorRequest
    ? resolveThreadVirtualizedAnchorRequest(model, anchorRequest).offset
    : null;
  const requestedContentEndOffset =
    !anchorRequest && isContentEndNavigationActive()
      ? Math.max(0, model.totalHeight + CONTENT_BOTTOM_PADDING - viewportHeightRef.current)
      : null;
  const transitionOffset =
    pendingInitialOffset ??
    requestedAnchorOffset ??
    (searchStartPending ? 0 : null) ??
    // 追記・実測で変わる末尾を先に描く。開始時の座標に固定すると新しい末尾の実測を待ち続ける。
    requestedContentEndOffset ??
    endpointJumpRender?.targetOffset ??
    (isModelTransition ? modelTransition.anchorOffset : null) ??
    currentOffset;
  const viewportHeight = viewportHeightRef.current;
  const prioritizeJumpMount =
    Platform.OS === "android" &&
    !searchStartPending &&
    prioritizeJumpMountRef.current &&
    !initialScrollAlignment &&
    loadedRef.current &&
    !anchorRequest &&
    !endpointJumpRender &&
    !isModelTransition;
  // 自走はつまみのジャンプと違い、次に入る行を通常スクロールと同じ予算で先に配置する。
  const autoScrolling = continuousProgrammaticScrollRef.current === "autoScroll";
  const canPrepareForBodyScroll =
    Platform.OS === "android" &&
    loadedRef.current &&
    (!continuousProgrammaticScrollRef.current || autoScrolling) &&
    !prioritizeJumpMount &&
    !anchorRequest &&
    !endpointJumpRender &&
    !searchStartPending &&
    requestedContentEndOffset === null &&
    !isModelTransition;
  const normalScrollPreparation = canPrepareForBodyScroll && (scrollActiveRef.current || autoScrolling);
  const bodyVelocity = normalScrollPreparation ? scrollMotionRef.current.velocity : 0;
  const isFastBodyScroll = Math.abs(bodyVelocity) >= FAST_BODY_PREPARATION_VELOCITY;
  const fastReverse = isFastBodyScroll && bodyVelocity < 0;
  const cellLookaheadDistance =
    Math.abs(bodyVelocity) * (isFastBodyScroll ? FAST_CELL_LOOKAHEAD_MS : IMMEDIATE_SCROLL_LOOKAHEAD_MS);
  if (
    Platform.OS === "android" &&
    supportsNativeScrollCorrection &&
    getPreparedItemHeight &&
    // 初回は対象の前後を準備済み。同じ可視行をもう一度探索しない。
    !preparingPopupTarget &&
    !anchorRequest &&
    !endpointJumpRender &&
    !refreshViewportAnchorRef.current
  ) {
    const boundary =
      loadedRef.current && !isContentEndNavigationActive()
        ? resolveVisibleReadBoundary(model, readBoundaryAnchor, transitionOffset, viewportHeightRef.current)
        : null;
    const firstIndexAfterBoundary = boundary ? boundary.index + (boundary.includeItem ? 1 : 0) : 0;
    refineVisibleItemEstimates(
      model,
      transitionOffset,
      // AAの縮小で下のレスが急に画面内に入るため、前向きの高速移動では次の1画面も見積もる。
      viewportHeight +
        (bodyVelocity >= FAST_BODY_PREPARATION_VELOCITY ? Math.min(viewportHeight, cellLookaheadDistance) : 0),
      (index) => (index >= firstIndexAfterBoundary ? prepareItemHeight(index) : undefined),
      MAX_RENDERED_ITEMS,
    );
  }
  // 仮の高さを更新した後で一度だけ補正する。操作開始後は同じ対象へ引き戻さない。
  useLayoutEffect(() => {
    if (!initialScrollAlignment || !loadedRef.current || !model.length) return;
    if (focusChanged) {
      popupFocusRef.current = { index: initialScrollIndex, alignment: initialScrollAlignment, interrupted: false };
      if (isContentEndNavigationActive()) interruptContentEndNavigation("navigation");
    } else if (popupFocusRef.current.interrupted || isContentEndNavigationActive()) return;
    if (viewportHeightRef.current <= 0) return;
    const target = pendingInitialOffset ?? getInitialLogicalOffset(model);
    const delta = target - getLogicalOffset();
    if (delta === 0) return;
    if (Platform.OS === "android" ? PixelRatio.roundToNearestPixel(delta) !== 0 : Math.abs(delta) > 0.5) {
      scrollToLogicalOffset(target, false, true, true);
    }
  });

  const deferOffscreenPreparation = useScrollPreparationIdle(
    nativeCorrection.sequence,
    Platform.OS === "android" &&
      supportsNativeScrollCorrection &&
      continuousProgrammaticScrollRef.current === "navigation" &&
      nativeCorrection.rebase &&
      !anchorRequest &&
      !endpointJumpRender &&
      !isModelTransition,
  );
  // Android 17の準備済み組版はTextViewを使わないため、TextViewの実配置確認は従来組版でだけ行う。
  const canCheckMountedCells =
    Platform.OS === "android" && Platform.Version < 37 && supportsNativeResponseMountedCellCoverage;
  // 初期位置・安価・戻るの絶対移動は文字配置を待たせない。移動先が未配置だと
  // nativeが命令を保留したまま、JSだけが到達済みと判断する。手動操作後に限り実配置を使う。
  const checkMountedPopupViewport = preparePopupTree && canCheckMountedCells && !followingPopup;
  const checkMountedThumbViewport =
    canCheckMountedCells &&
    supportsNativeMomentumStop &&
    continuousProgrammaticScrollRef.current &&
    nativeCorrection.rebase &&
    !isModelTransition &&
    !anchorRequest &&
    !searchStartPending;
  useLayoutEffect(() => {
    if (!checkMountedThumbViewport) {
      committedThumbOffsetsRef.current = [];
      return;
    }
    const offsets = committedThumbOffsetsRef.current;
    if (offsets.at(-1) === nativeCorrection.offset) return;
    committedThumbOffsetsRef.current = [
      ...offsets.slice(-(RETAINED_THUMB_VIEWPORT_COUNT - 1)),
      nativeCorrection.offset,
    ];
  }, [checkMountedThumbViewport, nativeCorrection.offset]);
  // 大きく離れた移動先では進行方向の先読みが次の命令までに使われない。
  // 可視帯は同じcommitで全件配置し、画面外の追加だけを命令が止まるまで保留する。
  const renderDrawDistance = deferOffscreenPreparation
    ? 0
    : endpointJumpRender
      ? getEndpointJumpRenderDrawDistance(drawDistance, endpointJumpRender.phase)
      : drawDistance;
  const adaptiveRenderDistance =
    !deferOffscreenPreparation &&
    !anchorRequest &&
    !endpointJumpRender &&
    !isModelTransition &&
    Math.abs(transitionOffset - currentOffset) < 0.5
      ? getAdaptiveVirtualizedDrawDistance(
          renderDrawDistance,
          viewportHeightRef.current,
          scrollMotionRef.current.velocity,
          Platform.OS === "android" ? { offset: transitionOffset, contentHeight: model.totalHeight } : undefined,
        )
      : { before: renderDrawDistance, after: renderDrawDistance, direction: 0 as const };
  // 指を離すたびに先読みを縮めると、次のフリックや反転で同じ画像を準備し直す。
  // 近くにメディアがある通常表示だけ、停止中も前後の余白を確保する。
  const mediaReserve =
    canPrepareForBodyScroll && !autoScrolling && mayRenderItemMedia && mediaActiveRange.end >= mediaActiveRange.start
      ? getThreadMediaReserve(drawDistance, viewportHeight)
      : 0;
  const requiredRenderRange = {
    start: model.indexAtOffset(Math.max(0, transitionOffset)),
    end: model.indexAtOffset(Math.max(0, transitionOffset) + viewportHeightRef.current),
  };
  // 末尾の到達確認中も、表示位置が安定した後は最初のフリックに備える。
  const prepareTreeRows =
    preparePopupTree &&
    initialPositionTransitionsReady &&
    Platform.OS === "android" &&
    loadedRef.current &&
    !isModelTransition &&
    !anchorRequest &&
    !endpointJumpRender &&
    !searchStartPending;
  // ポップアップでは画像の購読範囲は広げず、初期配置後に本文の反転用の余白だけを段階的に作る。
  const calculateRenderRangeAt = (logicalOffset: number) => {
    const popupReserve = (
      preparePopupTree
        ? prepareTreeRows
        : initialScrollAlignment && canPrepareForBodyScroll && initialPositionTransitionsReady
    )
      ? getPopupDrawReserve(drawDistance, viewportHeight, logicalOffset, model.totalHeight)
      : undefined;
    return calculateVirtualizedDrawRange(
      {
        beforeItemLimit: 56,
        minimumReserveItems: prepareTreeRows ? 6 : 0,
        drawDistance: renderDrawDistance,
        drawDistanceAfter: Math.max(popupReserve?.after ?? mediaReserve, adaptiveRenderDistance.after),
        drawDistanceBefore: Math.max(popupReserve?.before ?? mediaReserve, adaptiveRenderDistance.before),
        indexAtOffset: (offset) => model.indexAtOffset(offset),
        itemCount: model.length,
        logicalOffset,
        maxRenderedItems: MAX_RENDERED_ITEMS,
        viewportHeight: viewportHeightRef.current,
      },
      prepareTreeRows && logicalOffset === transitionOffset ? requiredRenderRange : undefined,
    );
  };
  const retainedItemRanges =
    anchorRequest || endpointJumpRender || isRetainedItemsResetTransition || searchStartPending
      ? []
      : retainedItemKeys.flatMap((key) => {
          const index = model.indexForItemKey(key);
          return index >= 0 ? [{ start: index, end: index }] : [];
        });
  if (checkMountedThumbViewport && deferOffscreenPreparation) {
    // 描画済みの移動先が位置通知より先に見える間も、その画面のセルを次のcommitで保持する。
    const observedOffset = lastNativePhysicalOffsetRef.current;
    const offsets = committedThumbOffsetsRef.current;
    const observedIndex = offsets.findIndex((offset) => Math.abs(offset - observedOffset) < 0.5);
    for (let i = observedIndex + 1; i < offsets.length; i++) {
      const offset = offsets[i];
      if (Math.abs(offset - nativeCorrection.offset) < 0.5) continue;
      retainedItemRanges.push(calculateRenderRangeAt(Math.max(0, offset + correctionDebtRef.current)));
    }
  }
  const transitionOnly =
    pendingInitialOffset !== null ||
    (anchorRequest !== null && anchorRequest !== undefined) ||
    searchStartPending ||
    isRetainedItemsResetTransition;
  const unmeasuredRange =
    viewportHeightRef.current > 0 ? null : clampVirtualizedRenderRange(visibleRange, model.length, initialTargetIndex);
  const { targetRange: targetRenderRange, renderRanges: desiredRenderRanges } = unmeasuredRange
    ? { targetRange: unmeasuredRange, renderRanges: [unmeasuredRange] }
    : resolveVirtualizedTransitionRenderRanges(
        // 移動先の本文が揃うまでは、実際に表示しているレスも描画窓へ含める。
        checkMountedThumbViewport
          ? Math.max(0, lastNativePhysicalOffsetRef.current + correctionDebtRef.current)
          : currentOffset,
        transitionOffset,
        transitionOnly,
        retainedItemRanges,
        model.length,
        calculateRenderRangeAt,
      );
  const prioritizeTargetMedia =
    pendingInitialOffset !== null ||
    isModelTransition ||
    transitionOffset !== currentOffset ||
    Boolean(continuousProgrammaticScrollRef.current && nativeCorrection.rebase);
  const { start: requiredStart, end: requiredEnd } = requiredRenderRange;
  useLayoutEffect(() => {
    const required = { start: requiredStart, end: requiredEnd };
    if (prioritizeTargetMedia) mediaPriorities.update(required);
    setInitialRequiredRange(required, (index) => model.getCacheKey(index));
  }, [mediaPriorities, model, prioritizeTargetMedia, requiredEnd, requiredStart, setInitialRequiredRange]);
  // 初回はモデル生成と同じcommitから可視セルを優先し、先読みの実測で安定待ちを延長しない。
  const deferInitialOffscreenMount = !initialPositionTransitionsReady || !popupReady;
  // ツリー・検索の切り替えと位置復元は可視行から配置し、画面外は通常のフレーム予算で追加する。
  const prioritizeResponseMount =
    deferInitialOffscreenMount ||
    (Platform.OS === "android" &&
      (!isModelTransition || isRetainedItemsResetTransition || searchStartPending || !!anchorRequest));
  // 高速フリックでは画面を追い越される前に、近くのセルを既存の予算内で先に配置する。
  const urgentPreparation =
    normalScrollPreparation &&
    (isFastBodyScroll ||
      needsVirtualizedPreparation({
        laidOutRange:
          laidOutCoverageRef.current?.getLaidOutRange(requiredRenderRange, getThreadLayoutAuditModelId(model)) ?? null,
        direction: adaptiveRenderDistance.direction,
        logicalOffset: transitionOffset,
        viewportHeight: viewportHeightRef.current,
        minimumReserve: getThreadVirtualizedWindowMinimumReserve(
          drawDistance,
          viewportHeightRef.current,
          adaptiveRenderDistance,
          Platform.OS === "android" && autoScrolling ? bodyVelocity : 0,
        ),
        minimumOppositeReserve: viewportHeight,
        itemCount: model.length,
        getItemStartOffset: (index) => model.offsetForIndex(index),
        getItemEndOffset: (index) => model.offsetForIndex(index) + (model.heights[index] ?? 0),
      }));
  // 高速フリックでは数フレーム先まで候補にし、追加件数と生成コストは既存の予算で制限する。
  const immediatePreparationRange =
    urgentPreparation && adaptiveRenderDistance.direction !== 0
      ? getDirectionalVirtualizedPriorityRange({
          direction: adaptiveRenderDistance.direction,
          indexAtOffset: (offset) => model.indexAtOffset(offset),
          itemCount: model.length,
          logicalOffset: transitionOffset,
          requestedAheadDistance: cellLookaheadDistance,
          viewportHeight: viewportHeightRef.current,
        })
      : undefined;
  // 高速フリック中は遠い画面外の長文を最後まで進めず、可視帯と進行先1画面へ予算を使う。
  // セルの保持・先読み範囲は変えず、停止後に全文準備を再開する。
  const contentPreparationRange = prioritizeJumpMount
    ? requiredRenderRange
    : normalScrollPreparation && isFastBodyScroll
      ? getDirectionalVirtualizedPriorityRange({
          direction: adaptiveRenderDistance.direction,
          indexAtOffset: (offset) => model.indexAtOffset(offset),
          itemCount: model.length,
          logicalOffset: transitionOffset,
          requestedAheadDistance: viewportHeightRef.current,
          viewportHeight: viewportHeightRef.current,
        })
      : targetRenderRange;
  // 長文の両端を先に揃え、長文中の減速・切り返しや高さの確定で隣のレスを作り直すのを避ける。
  const tallResponseMountRange = canPrepareForBodyScroll
    ? getTallResponseMountRange(requiredRenderRange, model.heights, viewportHeight)
    : requiredRenderRange;
  // ポップアップも移動中は通常レスと同じ反転用の余白を確保し、初期配置と静止中だけ小さく抑える。
  const bodyScrollMountRange = normalScrollPreparation
    ? getResponseScrollMountRange(
        requiredRenderRange,
        (offset) => model.indexAtOffset(offset),
        transitionOffset,
        viewportHeight,
      )
    : initialScrollAlignment
      ? getPopupMountRange(requiredRenderRange, targetRenderRange, transitionOffset, viewportHeight, (offset) =>
          model.indexAtOffset(offset),
        )
      : requiredRenderRange;
  const requiredMountRange =
    tallResponseMountRange === requiredRenderRange
      ? bodyScrollMountRange
      : {
          start: Math.min(tallResponseMountRange.start, bodyScrollMountRange.start),
          end: Math.max(tallResponseMountRange.end, bodyScrollMountRange.end),
        };
  const desiredMountRanges =
    requiredMountRange !== requiredRenderRange &&
    (requiredMountRange.start < targetRenderRange.start || requiredMountRange.end > targetRenderRange.end)
      ? mergeVirtualizedRenderRanges([...desiredRenderRanges, requiredMountRange], model.length)
      : desiredRenderRanges;
  const requestedRenderRanges = usePrioritizedMountRanges(
    desiredMountRanges,
    requiredMountRange,
    model.length,
    getThreadLayoutAuditModelId(model),
    prioritizeResponseMount,
    prioritizeJumpMount ? JUMP_INITIAL_RESPONSE_MOUNT_COUNT : Number.POSITIVE_INFINITY,
    adaptiveRenderDistance.direction,
    {
      // 逆方向は画像付きレスに下端から入る。直前の複数セルを画面に入る前に揃える。
      height: Math.max(1, viewportHeight * (fastReverse ? 1.5 : normalScrollPreparation || prepareTreeRows ? 1 : 0.5)),
      cost: fastReverse ? 12 : normalScrollPreparation ? 8 : 4,
      getHeight: (index) => model.heights[index] ?? DEFAULT_ITEM_HEIGHT,
      getCost: (index) => getItemMountCost?.(data[index], index) ?? 1,
    },
    immediatePreparationRange,
    urgentPreparation,
    deferInitialOffscreenMount || deferOffscreenPreparation,
  );
  /** 現在の画面と、次の約2フレームで入る配置済みセルの解除通知を先に届ける。 */
  const getCoveragePriorityRange = useCallback(() => {
    const current = modelRef.current;
    const offset = getLogicalOffset();
    const viewportHeight = viewportHeightRef.current;
    const limit = viewportHeight * 0.5;
    const travel =
      scrollActiveRef.current || continuousProgrammaticScrollRef.current
        ? Math.max(-limit, Math.min(limit, scrollMotionRef.current.velocity * 32))
        : 0;
    return {
      start: current.indexAtOffset(offset + Math.min(0, travel)),
      end: current.indexAtOffset(offset + Math.max(0, travel) + viewportHeight - 1),
    };
  }, [getLogicalOffset]);
  const {
    coverageSource,
    mountRanges: renderRanges,
    onLayout: acknowledgeItemLayout,
  } = useTwoPhaseRenderRanges(
    requestedRenderRanges,
    requiredRenderRange,
    model.length,
    getThreadLayoutAuditModelId(model),
    Platform.OS === "android" && !isModelTransition,
    getCoveragePriorityRange,
    false,
    deferOffscreenPreparation,
  );
  useLayoutEffect(() => {
    laidOutCoverageRef.current = coverageSource;
  });
  const forwardBodyLead =
    bodyVelocity >= FAST_BODY_PREPARATION_VELOCITY
      ? Math.min(viewportHeight, bodyVelocity * IMMEDIATE_SCROLL_LOOKAHEAD_MS)
      : 0;
  const forwardBodyEnd = transitionOffset + viewportHeight + forwardBodyLead;
  const reverseBodyStart = canPrepareForBodyScroll
    ? getReverseBodyPreparationOffset(transitionOffset, viewportHeight)
    : transitionOffset;
  const auditModelId = getThreadLayoutAuditModelId(model);
  const renderedItems: ReactElement[] = [];
  for (const renderRange of renderRanges) {
    for (let index = renderRange.start; index <= renderRange.end; index += 1) {
      const item = data[index];
      const layoutCacheKey = model.getCacheKey(index);
      if (item === undefined || layoutCacheKey === undefined) continue;
      const itemKey = model.getItemKey(index);
      const itemTop = model.offsetForIndex(index);
      const hasProgressiveBody = mayRenderItemBodyInChunks?.(item) ?? true;
      const hasMedia = mayRenderItemMedia?.(item) ?? false;
      const bodyVisible = index >= requiredRenderRange.start && index <= requiredRenderRange.end;
      // 描画窓が次に更新されるまでの先読みは3件に絞り、保持中の画面外セルにGPU領域を残さない。
      const cacheMediaDrawing =
        hasMedia && Platform.OS === "android" && autoScrolling && index >= requiredStart && index <= requiredEnd + 3;
      const isReservedTallNeighbor =
        tallResponseMountRange !== requiredRenderRange &&
        index >= tallResponseMountRange.start &&
        index <= tallResponseMountRange.end;
      const bodyAhead = forwardBodyLead > 0 && index >= requiredRenderRange.start && itemTop < forwardBodyEnd;
      const bodyTailAhead =
        reverseBodyStart < transitionOffset &&
        index < requiredRenderRange.start &&
        itemTop + (model.heights[index] ?? 0) > reverseBodyStart;
      let initialBodyRenderHeight = 0;
      if (
        hasProgressiveBody &&
        (bodyVisible || bodyAhead || bodyTailAhead) &&
        (getItemMountCost?.(item, index) ?? 0) > 1
      ) {
        if (bodyTailAhead) {
          initialBodyRenderHeight = Number.POSITIVE_INFINITY;
        } else if (deferOffscreenPreparation || bodyAhead) {
          // 現在の画面下端、フリック中は次に入る範囲の下端までを長文ごとに準備する。
          initialBodyRenderHeight =
            Math.ceil(Math.max(0, forwardBodyEnd - itemTop) / CONTINUOUS_BODY_HEIGHT_STEP) *
            CONTINUOUS_BODY_HEIGHT_STEP;
        } else {
          initialBodyRenderHeight =
            viewportHeight * (1 + Math.ceil(Math.max(0, transitionOffset - itemTop) / Math.max(1, viewportHeight)));
        }
      }
      renderedItems.push(
        <ThreadVirtualizedCell
          auditModelId={auditModelId}
          expectedHeight={model.heights[index] ?? 0}
          animatePosition={!suppressItemPositionTransition}
          correctionDebt={correctionDebt}
          // ポップアップは表示幅の確定で計測条件だけ変わる。旧Viewと同じ高さでも
          // 新しいキーで本文と配置を必ず通知し、旧条件の実測値と混ぜない。
          key={initialScrollAlignment ? layoutCacheKey : itemKey}
          itemKey={itemKey}
          layoutCacheKey={layoutCacheKey}
          item={item}
          index={index}
          contentActive={
            !hasProgressiveBody ||
            isReservedTallNeighbor ||
            bodyTailAhead ||
            (index >= contentPreparationRange.start && index <= contentPreparationRange.end)
          }
          mediaActive={
            !hasMedia ||
            // 画面外の保持専用セルまで画像を再開せず、今回の配置範囲でだけ先読みする。
            (mediaReserve > 0 && index >= targetRenderRange.start && index <= targetRenderRange.end) ||
            isReservedTallNeighbor ||
            // つまみ操作で先読みを止めた間も、nativeがまだ表示している直前の描画窓を維持する。
            deferOffscreenPreparation ||
            (Platform.OS === "android" && prioritizeTargetMedia && bodyVisible) ||
            (index >= mediaActiveRange.start && index <= mediaActiveRange.end)
          }
          cacheMediaDrawing={cacheMediaDrawing}
          mediaPriorities={hasMedia && mayRenderItemMedia ? mediaPriorities : undefined}
          initialBodyRenderHeight={initialBodyRenderHeight}
          renderItem={renderItem}
          minimumMountHeight={usesAtomicCellPlacement ? undefined : model.getMountMinimumHeight(index)}
          onItemLayout={handleItemLayout}
          onItemLaidOut={acknowledgeItemLayout}
          onItemContentReady={handleItemContentReady}
          stableMountHeight={usesAtomicCellPlacement ? undefined : model.getStableHeight(index)}
          top={itemTop}
        />,
      );
    }
  }

  const logicalContentHeight =
    Math.max(viewportHeightRef.current, model.totalHeight + CONTENT_BOTTOM_PADDING) + footerHeightRef.current;
  const physicalContentHeight = Math.max(viewportHeightRef.current, logicalContentHeight - correctionDebt);
  const resolvePlaceholderCoverage = (laidOutRanges: VirtualizedRenderRange[]) => ({
    contentEnd: model.totalHeight - correctionDebt,
    ranges: [
      // 先頭より前へ一時的にできる補正用の余白には、まだ表示していないレスがない。
      ...(correctionDebt < 0 ? [{ start: 0, end: -correctionDebt }] : []),
      ...laidOutRanges.map(({ start, end }) => ({
        start: model.offsetForIndex(start) - correctionDebt,
        end: model.offsetForIndex(end) + (model.heights[end] ?? 0) - correctionDebt,
      })),
    ],
  });
  const bodyFrameScheduler = useResponseBodyFrameScheduler((key) => {
    const currentModel = modelRef.current;
    const index = currentModel.indexForItemKey(key);
    if (index < 0) return [3, Number.POSITIVE_INFINITY];
    const start = currentModel.offsetForIndex(index);
    const end = start + (currentModel.heights[index] ?? 0);
    return resolveResponseBodyTaskPriority(
      start,
      end,
      getLogicalOffset(),
      viewportHeightRef.current,
      scrollMotionRef.current.velocity,
    );
  });
  const renderedMeasurementRevision = measuredLayoutRevisionRef.current;
  useLayoutEffect(() => {
    // 初めての表示順では実測後に折り返しが減ることがある。指操作や別の移動が始まれば補正しない。
    if (modeSwitchPendingRef.current && committedMeasurementRef.current?.revision !== renderedMeasurementRevision) {
      const end = getResponseEndOffset();
      if (
        !anchorRequest &&
        !scrollActiveRef.current &&
        !isContentEndNavigationActive() &&
        getLogicalOffset() - end >= 0.5
      ) {
        scrollToLogicalOffset(end, false, true, true, "layout");
      }
    }
    committedMeasurementRef.current = { model, revision: renderedMeasurementRevision };
    if (layoutCommitFrameRef.current === null && renderedMeasurementRevision === measuredLayoutRevisionRef.current) {
      pendingLayoutStartRef.current = Infinity;
      if (!initialLoadNotifiedRef.current && model === modelRef.current) checkCommittedStart();
    }
    itemPositionTransitionSuppressionRef.current = false;
  });
  const webUserScrollProps =
    Platform.OS === "web" ? { onTouchMove: handleWebUserScroll, onWheel: handleWebUserScroll } : {};
  return (
    <ThreadCompetingGestureProvider cancelCompetingGesture={cancelCompetingTouchGesture}>
      <View style={[styles.scroller, !popupReady && styles.preparing]} pointerEvents={popupReady ? "auto" : "none"}>
        {Platform.OS === "android" ? (
          <LaidOutScrollPlaceholder
            scrollViewRef={scrollRef}
            source={coverageSource}
            resolveCoverage={resolvePlaceholderCoverage}
            correctionSequence={nativeCorrection.sequence}
            rebaseCorrection={nativeCorrection.rebase}
            correctionOffset={nativeCorrection.offset}
            correctionStopsMomentum={nativeCorrection.stopsMomentum || checkMountedThumbViewport}
            mountedCellContainerRef={mountedCellContainerRef}
            useMountedCellCoverage={checkMountedThumbViewport || checkMountedPopupViewport}
            stopMomentumSequence={stopMomentumSequence}
            responseSkeletonBorder
            diagnosticsEnabled={isThreadLayoutTraceEnabled()}
            nativeOffset={nativeScrollOffset}
            viewportHeight={viewportHeightRef.current}
          />
        ) : null}
        <GestureDetector
          gesture={composedScrollGesture}
          touchAction={ignoreHistorySwipe ? "pan-y" : undefined}
          userSelect={ignoreHistorySwipe ? "auto" : undefined}
        >
          <Animated.ScrollView
            contentOffset={popupMountOffset}
            {...webUserScrollProps}
            ref={scrollRef}
            scrollViewOffset={requiresAnimatedScrollPlaceholderOffset ? nativeScrollOffset : undefined}
            decelerationRate={decelerationRate}
            nestedScrollEnabled
            onContentSizeChange={handleNativeContentSizeChange}
            onLayout={handleLayout}
            onMomentumScrollBegin={(event) => {
              observeNativeContentHeight(event.nativeEvent.contentSize.height, true);
              observeNativeScrollOffset(event);
              publishNativeScrollPosition(event.nativeEvent.contentOffset.y);
              scrollActiveRef.current = true;
              onMomentumScrollBegin?.(adjustScrollEvent(event));
            }}
            onMomentumScrollEnd={(event) => {
              observeNativeContentHeight(event.nativeEvent.contentSize.height, true);
              observeNativeScrollOffset(event);
              publishNativeScrollPosition(event.nativeEvent.contentOffset.y);
              settleAtContentStart();
              const adjustedEvent = adjustScrollEvent(event);
              // 親の接触状態・世代確認を通してから補正する。旧慣性の終了通知で
              // 指保持中にscrollToを発行すると、停止した位置を再び動かしてしまう。
              if (onMomentumScrollEnd) onMomentumScrollEnd(adjustedEvent);
              else finishUserScroll();
            }}
            onScroll={handleScroll}
            onScrollBeginDrag={(event) => {
              observeNativeContentHeight(event.nativeEvent.contentSize.height, true);
              observeNativeScrollOffset(event);
              // 指操作を受け付けた時点で追従要求を先に止め、同じdrag開始offsetから末尾命令を再送しない。
              contentStartJumpPendingRef.current = false;
              beginUserScroll();
              publishNativeScrollPosition(event.nativeEvent.contentOffset.y);
              onScrollBeginDrag?.(adjustScrollEvent(event));
            }}
            onScrollEndDrag={(event) => {
              observeNativeContentHeight(event.nativeEvent.contentSize.height, true);
              observeNativeScrollOffset(event);
              publishNativeScrollPosition(event.nativeEvent.contentOffset.y);
              onScrollEndDrag?.(adjustScrollEvent(event));
            }}
            removeClippedSubviews={false}
            scrollEnabled={scrollEnabled}
            scrollEventThrottle={scrollEventThrottle}
            showsVerticalScrollIndicator={showsVerticalScrollIndicator}
            persistentScrollbar={persistentScrollbar}
            style={styles.scroller}
            contentContainerStyle={
              Platform.OS === "web" && ignoreHistorySwipe ? WEB_HISTORY_SWIPE_SCROLL_STYLE : undefined
            }
          >
            <View
              ref={supportsNativeResponseMountedCellCoverage ? mountedCellContainerRef : undefined}
              collapsable={!supportsNativeResponseMountedCellCoverage}
              style={{ height: physicalContentHeight }}
            >
              <ResponseBodyFrameContext.Provider value={bodyFrameScheduler}>
                {renderedItems}
              </ResponseBodyFrameContext.Provider>
              <View
                onLayout={(event) => {
                  const nextHeight = event.nativeEvent.layout.height;
                  if (Math.abs(footerHeightRef.current - nextHeight) < 0.5) return;
                  footerHeightRef.current = nextHeight;
                  invalidateResponseEndGeometry();
                  forceLayoutRevision((current) => current + 1);
                  onContentSizeChange?.(0, getLogicalContentHeight());
                  invalidateAnchorSettlement();
                  if (isContentEndNavigationActive()) updateResponseEndNavigationLayout();
                }}
                style={[styles.footer, { top: model.totalHeight - correctionDebt }]}
              >
                {ListFooterComponent}
              </View>
            </View>
          </Animated.ScrollView>
        </GestureDetector>
      </View>
    </ThreadCompetingGestureProvider>
  );
};

export const ThreadVirtualizedList = forwardRef(ThreadVirtualizedListInner) as <T>(
  props: ThreadVirtualizedListProps<T> & { ref?: ForwardedRef<ThreadVirtualizedListHandle> },
) => ReactElement;

const styles = StyleSheet.create({
  scroller: { flex: 1 },
  preparing: { opacity: 0 },
  footer: { position: "absolute", right: 0, left: 0 },
});
