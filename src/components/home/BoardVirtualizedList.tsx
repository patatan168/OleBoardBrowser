/** ホーム一覧向けの可変高仮想スクロールと、共通設定に従う追従つまみを提供する。 */
import {
  type ReactNode,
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
  Platform,
  RefreshControl,
  type ScrollView as ScrollViewType,
  type StyleProp,
  StyleSheet,
  type TextStyle,
  View,
  type ViewStyle,
} from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Reanimated, {
  scrollTo,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";
import { scheduleOnRN, scheduleOnUI } from "react-native-worklets";
import { getScrollbarThumbStyle, ScrollbarVisibleRange } from "@/components/common/ScrollbarThumb";
import { useWindowDimensions } from "@/components/common/useWindowDimensions";
import { IgnoreHistorySwipeContext, WEB_HISTORY_SWIPE_SCROLL_STYLE } from "@/components/navigation/useHistorySwipe";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { LaidOutScrollPlaceholder } from "@/components/thread/LaidOutScrollPlaceholder";
import {
  supportsNativeMomentumScrollCorrection,
  supportsNativeMomentumStop,
  supportsNativeMountedCellCoverage,
  supportsNativeScrollCorrection,
  supportsNativeTextPreview,
} from "@/components/thread/NativeThreadScrollPlaceholder";
import type { NativeHomePreviewRow } from "@/components/thread/nativeTextPreview";
import type { ItemLayoutMeasurement } from "@/components/thread/StabilizedItemContainer";
import {
  type LaidOutCoverageSource,
  usePrioritizedMountRanges,
  useTwoPhaseRenderRanges,
} from "@/components/thread/usePrioritizedMountRanges";
import { createBoardItemMeasurements } from "@/functions/board/boardItemMeasurements";
import { createBoardMeasurementBatch } from "@/functions/board/boardMeasurementBatch";
import {
  areBoardVirtualizedRangesEqual,
  type BoardListKeyIndex,
  type BoardListPosition,
  captureBoardListPosition,
  createBoardListKeyIndex,
  createBoardVirtualizedLayout,
  getBoardDirectionalPriorityRange,
  getBoardListReplacementOffset,
  getBoardPlaceholderCoverage,
  getBoardPriorityAheadDistance,
  getBoardScrollbarMetrics,
  getBoardVirtualizedRange,
  getBoardVirtualizedWindowMinimumReserve,
  HOME_SCROLL_RESERVE_VIEWPORTS,
  isFastBoardScroll,
  mergeBoardVirtualizedRanges,
  resolveBoardHeightCorrection,
  resolveBoardListPosition,
  resolveBoardVirtualizedWindowRange,
} from "@/functions/board/boardVirtualizedList";
import { createNativeRelativeRebase } from "@/functions/board/nativeRelativeRebase";
import { getPreparedBoardHeightCorrection } from "@/functions/board/preparedBoardHeightCorrection";
import type { InteractionSettings } from "@/functions/settings/interactionSettings";
import { isThreadLayoutTraceEnabled, traceThreadLayout } from "@/functions/thread/threadLayoutTrace";
import { needsVirtualizedPreparation } from "@/functions/thread/virtualizedPreparation";
import {
  getAdaptiveVirtualizedDrawDistance,
  getVirtualizedScrollVelocity,
  updateRetainedItemKeys,
} from "@/functions/thread/virtualizedRenderRange";
import { HomeVirtualizedCell } from "./HomeVirtualizedCell";
import { createHomeListPreview, encodeHomeListGeometry } from "./homeListPreview";
import { usePreparedHomeHeights } from "./usePreparedHomeHeights";
import { usePreparedHomeScrollbar } from "./usePreparedHomeScrollbar";

const OVERSCAN_DISTANCE = 420;
const SCROLL_EVENT_THROTTLE = 16;
const NATIVE_THUMB_DRAG_ACTIVATION_DISTANCE = 6;
const NATIVE_HORIZONTAL_GESTURE_CANCEL_DISTANCE = 10;
const RETAINED_VIEWPORT_BUDGET = 8;
const RETAINED_ITEM_LIMIT = 120;
const SCROLLBAR_RETAINED_VIEWPORT_BUDGET = 2;
const SCROLLBAR_RETAINED_ITEM_LIMIT = 8;

export type HomeVirtualizedItem = { key: string };

export type HomeVirtualizedCellRenderProps = {
  key: string;
  onLayout?: (event: ItemLayoutMeasurement) => void;
  style: StyleProp<ViewStyle & TextStyle>;
};

export type BoardListNavigation = { firstVisibleIndex: () => number; jumpTo: (key: string) => void };
export type HomeListPosition = { scope: string; position: BoardListPosition };

type Props<Item extends HomeVirtualizedItem> = {
  items: readonly Item[];
  getPreviewRow?: (item: Item) => NativeHomePreviewRow;
  /** 検索条件の変更時に、先頭の描画とスクロールを同じcommitへ揃える。 */
  scrollToStartKey?: string;
  /** 同じ表示条件で項目を差し替えるときに、表示中の行を保持する。 */
  preservePositionKey?: string;
  /** 画面を抜ける時だけ位置を記録し、同じ一覧を開き直したときに使う。 */
  returnPositionRef?: React.RefObject<HomeListPosition | null>;
  navigationRef?: React.RefObject<BoardListNavigation | null>;
  /** タイトルが複数行になる一覧で、自然高と確定済み外寸を同期する。 */
  stabilizeItemHeight?: boolean;
  /** 一覧の取得中にスクロール領域を先に配置し、初回の行生成と分ける。 */
  prepareScrollView?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
  refreshColors?: readonly string[];
  refreshProgressBackgroundColor?: string;
  refreshTintColor?: string;
  estimateItemHeight: (item: Item, viewportWidth: number) => number;
  prepareItemHeights?: (viewportWidth: number) => Promise<ReadonlyMap<string, number> | null>;
  /** 一覧更新時にも再利用できる行高を、行の内容から判定する。 */
  getPreparedHeightIdentity?: (item: Item) => string;
  renderItem: (item: Item, cell: HomeVirtualizedCellRenderProps) => ReactNode;
  emptyComponent?: ReactNode;
  scrollbarSettings: Pick<
    InteractionSettings,
    | "threadScrollbarEnabled"
    | "threadScrollbarSide"
    | "threadScrollbarStationaryTouchSlop"
    | "threadScrollbarTrackTapEnabled"
    | "threadScrollbarWidth"
  >;
};

/** 配置済み区間が現在の可視行を途切れなく含むか判定する。 */
function isVisibleRangeLaidOut(
  laidOutRanges: readonly Readonly<{ start: number; end: number }>[],
  visibleRange: Readonly<{ start: number; end: number }>,
) {
  if (visibleRange.end <= visibleRange.start) return true;
  return laidOutRanges.some((range) => range.start <= visibleRange.start && range.end >= visibleRange.end - 1);
}

/** inclusiveな描画区間に含まれる行数を数える。 */
function countBoardVirtualizedItems(ranges: readonly Readonly<{ start: number; end: number }>[]) {
  return ranges.reduce((count, range) => count + Math.max(0, range.end - range.start + 1), 0);
}

/** 可変高のホーム一覧を表示範囲周辺だけ描画し、共通スクロールバーを提供する。 */
export function HomeVirtualizedList<Item extends HomeVirtualizedItem>({
  items,
  getPreviewRow,
  scrollToStartKey,
  preservePositionKey,
  returnPositionRef,
  navigationRef,
  stabilizeItemHeight = false,
  prepareScrollView = false,
  refreshing = false,
  onRefresh,
  refreshColors,
  refreshProgressBackgroundColor,
  refreshTintColor,
  estimateItemHeight,
  prepareItemHeights,
  getPreparedHeightIdentity,
  renderItem,
  emptyComponent,
  scrollbarSettings,
}: Props<Item>) {
  const { isDark } = useAppTheme();
  const historySwipeEnabled = Boolean(useContext(IgnoreHistorySwipeContext));
  const { width: windowWidth, height: windowHeight, fontScale } = useWindowDimensions();
  const mountedCellContainerRef = useRef<React.ComponentRef<typeof View>>(null);
  const scrollRef = useAnimatedRef<React.ComponentRef<typeof ScrollViewType>>();
  const scrollOffsetRef = useRef(0);
  const physicalScrollOffsetRef = useRef(0);
  const scrollbarBusyRef = useRef(false);
  const scrollbarOriginRangeRef = useRef<{ start: number; end: number } | null>(null);
  const updateScrollOffsetRef = useRef<((offset: number, timestamp: number) => void) | null>(null);
  const correctionDebtRef = useRef(0);
  const correctionFrameRef = useRef<number | null>(null);
  const reconcileAfterScrollbarRef = useRef<(() => void) | null>(null);
  const dragEndFrameRef = useRef<number | null>(null);
  const scrollActiveRef = useRef(false);
  const scrollMotionRef = useRef({ offset: 0, time: 0, velocity: 0 });
  const laidOutCoverageRef = useRef<LaidOutCoverageSource | null>(null);
  const preparationRequestRef = useRef({ start: -1, end: -1, direction: 0, modelId: -1 });
  const lastTracedVisibleRangeRef = useRef({ start: -1, end: -1 });
  const rangeRequestIdRef = useRef(0);
  const [measuredHeights, setMeasuredHeights] = useState<ReadonlyMap<string, number>>(() => new Map());
  const [viewportHeight, setViewportHeight] = useState(0);
  // 取得が初回レイアウトより早いときも、バーを除いた幅でタイトル高を推定する。
  const [viewportWidth, setViewportWidth] = useState(() =>
    Math.max(1, windowWidth - (scrollbarSettings.threadScrollbarEnabled ? scrollbarSettings.threadScrollbarWidth : 0)),
  );
  const [correctionDebt, setCorrectionDebt] = useState(0);
  const [stopMomentumSequence, setStopMomentumSequence] = useState(0);
  /** バーが始まった時だけ、旧フリックの軌道を終了する命令を送る。 */
  const stopScrollbarMomentum = useCallback(() => {
    if (supportsNativeMomentumStop) setStopMomentumSequence((sequence) => sequence + 1);
  }, []);
  const [nativeRebase, setNativeRebase] = useState<{
    sequence: number;
    offset: number;
    relative: boolean;
    cancelled?: boolean;
  }>({ sequence: 0, offset: 0, relative: false });
  const committedRebaseSequenceRef = useRef(0);
  useLayoutEffect(() => {
    committedRebaseSequenceRef.current = nativeRebase.sequence;
  }, [nativeRebase.sequence]);
  /** 同じcommitに届く実測補正と事前計測補正を、nativeへ送る前にも合算する。 */
  const queueNativeRelativeRebase = useCallback((delta: number) => {
    setNativeRebase((current) => createNativeRelativeRebase(current, committedRebaseSequenceRef.current, delta));
  }, []);
  const [, setScrollbarPreparationSequence] = useState(0);
  const [, setScrollRevision] = useState(0);
  const [retainedItemKeys, setRetainedItemKeys] = useState<readonly string[]>([]);
  const renderRangeRef = useRef({ start: 0, end: 0 });
  const renderRangeModelIdRef = useRef<number | null>(null);
  const nativeScrollOffset = useSharedValue(0);
  const nativeCorrectionDebt = useSharedValue(0);
  const nativeThumbTop = useSharedValue(0);
  const nativeDragActive = useSharedValue(false);
  const nativeDragStartPageY = useSharedValue(0);
  const nativeDragStartThumbTop = useSharedValue(0);
  const nativeMaximumThumbTravel = useSharedValue(0);
  const nativeMaximumScrollOffset = useSharedValue(0);
  const nativeThumbHeight = useSharedValue(0);
  const nativeDragging = useSharedValue(false);
  const nativeLatestScrollOffset = useSharedValue(0);
  const nativeLatestScrollTimestamp = useSharedValue(0);
  const nativeLatestScrollSequence = useSharedValue(0);
  const nativeScrollDispatchPending = useSharedValue(false);
  const committedScrollToStartKeyRef = useRef(scrollToStartKey);
  const searchStartPending =
    scrollToStartKey !== undefined && committedScrollToStartKeyRef.current !== scrollToStartKey;

  const committedIndex = useRef<BoardListKeyIndex | undefined>(undefined);
  const keyIndex = useMemo(() => createBoardListKeyIndex(items, committedIndex.current), [items]);
  const { keys: itemKeys, indexByKey: itemIndexByKey } = keyIndex;
  const renderModelRef = useRef({ id: 1, itemKeys, viewportWidth });
  if (renderModelRef.current.itemKeys !== itemKeys || renderModelRef.current.viewportWidth !== viewportWidth) {
    renderModelRef.current = { id: renderModelRef.current.id + 1, itemKeys, viewportWidth };
  }
  const renderModelId = renderModelRef.current.id;
  const { heights: preparedHeights, flush: flushPreparedHomeHeights } = usePreparedHomeHeights({
    items,
    modelId: renderModelId,
    width: viewportWidth,
    fontScale,
    ready: viewportHeight > 0,
    prepare: prepareItemHeights,
    getHeightIdentity: getPreparedHeightIdentity,
    onPrepared: (heights) => {
      // 操作中に4000行の原点を切り替えず、実際の終了通知で反映する。
      if (scrollActiveRef.current || scrollbarBusyRef.current || measurementBatchRef.current?.hasPending())
        return false;
      const physical = physicalScrollOffsetRef.current;
      const delta = getPreparedBoardHeightCorrection(
        itemKeys,
        liveLayoutRef.current.layout,
        measuredHeights,
        heights,
        physical + correctionDebtRef.current,
        liveLayoutRef.current.viewportHeight,
      );
      const debt = correctionDebtRef.current + delta;
      physicalScrollOffsetRef.current = physical;
      scrollOffsetRef.current = physical + debt;
      if (supportsNativeMomentumScrollCorrection && Math.abs(debt) >= 0.5) {
        physicalScrollOffsetRef.current += debt;
        correctionDebtRef.current = 0;
        setCorrectionDebt(0);
        queueNativeRelativeRebase(debt);
      } else {
        correctionDebtRef.current = debt;
        setCorrectionDebt(debt);
      }
      return true;
    },
  });
  // 実測更新では全文を走査せず、背景計測がある行は文字数の概算を使わない。
  const estimatedHeights = useMemo(
    () => items.map((item) => Math.max(1, preparedHeights?.get(item.key) ?? estimateItemHeight(item, viewportWidth))),
    [estimateItemHeight, items, preparedHeights, viewportWidth],
  );
  const layout = useMemo(
    () =>
      createBoardVirtualizedLayout(itemKeys, measuredHeights, {
        estimates: estimatedHeights,
        indexByKey: itemIndexByKey,
      }),
    [estimatedHeights, itemIndexByKey, itemKeys, measuredHeights],
  );
  const textPreview = useMemo(
    () => (supportsNativeTextPreview && getPreviewRow ? createHomeListPreview(items, getPreviewRow) : undefined),
    [items, getPreviewRow],
  );
  const previewGeometry = useMemo(
    () => (textPreview ? encodeHomeListGeometry(renderModelId, layout.heights, correctionDebt) : undefined),
    [renderModelId, layout.heights, correctionDebt, textPreview],
  );
  const measurementBatchRef = useRef<ReturnType<typeof createBoardMeasurementBatch> | null>(null);
  const measurementFlushQueuedRef = useRef(false);
  if (measurementBatchRef.current === null) {
    measurementBatchRef.current = createBoardMeasurementBatch({
      schedule: requestAnimationFrame,
      cancel: cancelAnimationFrame,
      getModelId: () => renderModelRef.current.id,
      commit: (updates) => {
        setMeasuredHeights((current) => {
          const next = new Map(current);
          for (const [key, height] of updates) next.set(key, height);
          return next;
        });
        const debt = correctionDebtRef.current;
        if (supportsNativeMomentumScrollCorrection && !scrollbarBusyRef.current && Math.abs(debt) >= 0.5) {
          // 慣性終了まで原点を溜めず、実位置に対する差分を行配置と同じ描画直前に適用する。
          physicalScrollOffsetRef.current += debt;
          scrollOffsetRef.current = physicalScrollOffsetRef.current;
          correctionDebtRef.current = 0;
          setCorrectionDebt(0);
          queueNativeRelativeRebase(debt);
        } else {
          setCorrectionDebt(debt);
          reconcileAfterMeasurementRef.current();
        }
      },
    });
  }
  useEffect(() => () => measurementBatchRef.current?.cancel(), []);
  const measurementContext = {
    modelId: renderModelId,
    keys: itemKeys,
    layout,
    measuredHeights,
    heightTolerance: stabilizeItemHeight ? 0.001 : 0.5,
  };
  const measurementsRef = useRef<ReturnType<typeof createBoardItemMeasurements> | null>(null);
  if (measurementsRef.current === null) measurementsRef.current = createBoardItemMeasurements(measurementContext);
  const liveLayoutRef = useRef({ layout, viewportHeight, renderModelId, keys: itemKeys, items, preservePositionKey });
  const [jump, requestJump] = useState<BoardListPosition | null>(null);
  const lastJump = useRef(jump);
  useImperativeHandle(
    navigationRef,
    () => ({
      firstVisibleIndex: () =>
        getBoardVirtualizedRange(liveLayoutRef.current.layout, scrollOffsetRef.current, 0, 0).start,
      jumpTo: (key) => requestJump({ key, withinRow: 0 }),
    }),
    [],
  );
  const restorePending = useRef(true);
  const saved = restorePending.current && viewportHeight > 0 ? returnPositionRef?.current : null;
  const target = jump !== lastJump.current ? jump : saved?.scope === preservePositionKey ? saved?.position : null;
  const restoredOffset = target ? resolveBoardListPosition(target, layout, itemIndexByKey, viewportHeight) : undefined;
  useLayoutEffect(() => {
    lastJump.current = jump;
    if (viewportHeight > 0 && items.length) restorePending.current = false;
  }, [viewportHeight, items.length, jump]);
  useLayoutEffect(() => {
    if (!returnPositionRef) return;
    return () => {
      const live = liveLayoutRef.current;
      if (!live.preservePositionKey || !live.keys.length || !live.viewportHeight) return;
      const position = captureBoardListPosition(live.keys, live.layout, scrollOffsetRef.current);
      returnPositionRef.current = position ? { scope: live.preservePositionKey, position } : null;
    };
  }, [returnPositionRef]);
  const previous = liveLayoutRef.current;
  const currentOffset = physicalScrollOffsetRef.current + correctionDebt;
  const replacementOffset =
    !searchStartPending &&
    preservePositionKey !== undefined &&
    preservePositionKey === previous.preservePositionKey &&
    items !== previous.items
      ? getBoardListReplacementOffset(previous, layout, itemIndexByKey, currentOffset, viewportHeight)
      : currentOffset;
  const resetOffset = searchStartPending
    ? 0
    : (restoredOffset ?? (replacementOffset !== currentOffset ? replacementOffset : null));
  const renderOffset = resetOffset ?? scrollOffsetRef.current;
  useLayoutEffect(() => {
    measurementsRef.current?.commit(measurementContext);
    committedIndex.current = keyIndex;
    liveLayoutRef.current = { layout, viewportHeight, renderModelId, keys: itemKeys, items, preservePositionKey };
    measurementBatchRef.current?.acknowledge(measuredHeights);
    flushPreparedHomeHeights();
  });
  const getLiveVisibleRange = useCallback(() => {
    const live = liveLayoutRef.current;
    const visible = getBoardVirtualizedRange(live.layout, scrollOffsetRef.current, live.viewportHeight, 0);
    return { start: visible.start, end: visible.end - 1 };
  }, []);
  const adaptiveDistance = getAdaptiveVirtualizedDrawDistance(
    Math.max(OVERSCAN_DISTANCE, viewportHeight * HOME_SCROLL_RESERVE_VIEWPORTS),
    viewportHeight,
    scrollMotionRef.current.velocity,
  );
  // 終了後の本文フリックは次の入力まで待てないため、バーの準備終了と同時に先読みを戻す。
  const deferScrollbarPreparation = scrollbarBusyRef.current;
  const desiredRange = getBoardVirtualizedRange(
    layout,
    renderOffset,
    viewportHeight,
    deferScrollbarPreparation
      ? {
          before: 0,
          after: 0,
        }
      : adaptiveDistance,
  );
  const minimumWindowReserve = getBoardVirtualizedWindowMinimumReserve(
    OVERSCAN_DISTANCE,
    viewportHeight,
    OVERSCAN_DISTANCE,
  );
  if (renderRangeModelIdRef.current !== renderModelId || resetOffset !== null) {
    renderRangeModelIdRef.current = renderModelId;
    renderRangeRef.current = desiredRange;
  } else {
    renderRangeRef.current = resolveBoardVirtualizedWindowRange({
      currentRange: renderRangeRef.current,
      direction: 0,
      layout,
      minimumReserve: minimumWindowReserve,
      nextRange: desiredRange,
      scrollOffset: renderOffset,
      viewportHeight,
    });
  }
  const range = deferScrollbarPreparation ? desiredRange : renderRangeRef.current;
  const retainedRanges = (searchStartPending ? [] : retainedItemKeys).flatMap((key) => {
    const index = itemIndexByKey.get(key) ?? -1;
    return index >= 0 ? [{ start: index, end: index + 1 }] : [];
  });
  const normalRenderRanges = mergeBoardVirtualizedRanges(
    [
      range,
      ...retainedRanges,
      ...(!searchStartPending && scrollbarOriginRangeRef.current ? [scrollbarOriginRangeRef.current] : []),
    ],
    items.length,
  );
  const scrollbarBusy = scrollbarBusyRef.current;
  const visibleRange = getBoardVirtualizedRange(layout, renderOffset, viewportHeight, 0);
  const priorityAheadDistance = getBoardPriorityAheadDistance(
    viewportHeight,
    adaptiveDistance.direction < 0 ? adaptiveDistance.before : adaptiveDistance.after,
  );
  const priorityRange = getBoardDirectionalPriorityRange(
    layout,
    renderOffset,
    viewportHeight,
    adaptiveDistance.direction,
    priorityAheadDistance,
  );
  const normalScroll = Platform.OS === "android" && scrollActiveRef.current && !nativeDragging.get();
  // 高速フリック中も一度に追加する行数は16件まで。進行方向の高さ予算だけを最大3画面へ広げる。
  const fastScroll =
    normalScroll && !scrollbarBusy && isFastBoardScroll(scrollMotionRef.current.velocity, viewportHeight);
  const preparationHeight = fastScroll ? priorityAheadDistance : viewportHeight;
  const visibleMountRange = { start: visibleRange.start, end: visibleRange.end - 1 };
  const urgentPreparation =
    scrollbarBusy ||
    fastScroll ||
    (normalScroll &&
      needsVirtualizedPreparation({
        laidOutRange: laidOutCoverageRef.current?.getLaidOutRange(visibleMountRange, renderModelId) ?? null,
        direction: adaptiveDistance.direction,
        logicalOffset: scrollOffsetRef.current,
        viewportHeight,
        minimumReserve: getBoardVirtualizedWindowMinimumReserve(
          OVERSCAN_DISTANCE,
          viewportHeight,
          adaptiveDistance.direction < 0 ? adaptiveDistance.before : adaptiveDistance.after,
        ),
        itemCount: items.length,
        getItemStartOffset: (index) => layout.offsets[index] ?? 0,
        getItemEndOffset: (index) => (layout.offsets[index] ?? 0) + (layout.heights[index] ?? 0),
      }));
  const immediateRange = deferScrollbarPreparation
    ? desiredRange
    : urgentPreparation && adaptiveDistance.direction !== 0
      ? getBoardDirectionalPriorityRange(
          layout,
          scrollOffsetRef.current,
          viewportHeight,
          adaptiveDistance.direction,
          preparationHeight,
        )
      : null;
  // 先頭では画面外を3件ずつ補い、1件ごとに一覧全体を更新しない。
  const preparingThreadStart = stabilizeItemHeight && renderOffset === 0 && !scrollActiveRef.current && !scrollbarBusy;
  const requestedRenderRanges = usePrioritizedMountRanges(
    normalRenderRanges.filter(({ start, end }) => end > start).map(({ start, end }) => ({ start, end: end - 1 })),
    normalScroll || deferScrollbarPreparation
      ? visibleMountRange
      : priorityRange.end > priorityRange.start
        ? { start: priorityRange.start, end: priorityRange.end - 1 }
        : { start: 0, end: -1 },
    items.length,
    renderModelId,
    Platform.OS === "android",
    Number.POSITIVE_INFINITY,
    adaptiveDistance.direction,
    {
      height: Math.max(1, preparationHeight),
      cost: preparingThreadStart ? 3 : 16,
      getHeight: (index) => layout.heights[index] ?? 1,
      getCost: () => 1,
    },
    immediateRange ? { start: immediateRange.start, end: immediateRange.end - 1 } : undefined,
    urgentPreparation || preparingThreadStart,
  );
  // 保持中の実表示は先読み予算に入れない。行高・補正の変化で下端に増えた行も即時に残す。
  // 初回のonLayout前も一画面分は同じcommitで配置する。復元・バー計算には実測高だけを使う。
  const initialThreadHeight = stabilizeItemHeight && Platform.OS === "android" ? windowHeight : 0;
  const physicalVisibleRange = getBoardVirtualizedRange(
    layout,
    resetOffset ?? currentOffset,
    viewportHeight || initialThreadHeight,
    0,
  );
  const protectedRenderRanges = mergeBoardVirtualizedRanges(
    [...requestedRenderRanges.map(({ start, end }) => ({ start, end: end + 1 })), physicalVisibleRange],
    items.length,
  ).map(({ start, end }) => ({ start, end: end - 1 }));
  const {
    laidOutRanges,
    coverageSource,
    mountRanges,
    onLayout: acknowledgeItemLayout,
  } = useTwoPhaseRenderRanges(
    protectedRenderRanges,
    visibleRange.end > visibleRange.start
      ? { start: visibleRange.start, end: visibleRange.end - 1 }
      : { start: 0, end: -1 },
    items.length,
    renderModelId,
    Platform.OS === "android" && resetOffset === null,
    getLiveVisibleRange,
  );
  useLayoutEffect(() => {
    laidOutCoverageRef.current = coverageSource;
  });
  const {
    requestScroll: requestScrollbarScroll,
    nativePreparing: nativeScrollbarPreparing,
    cancelPreparation: cancelScrollbarPreparation,
    acknowledgeNativeScroll,
  } = usePreparedHomeScrollbar({
    liveLayoutRef,
    correctionDebtRef,
    physicalScrollOffsetRef,
    updateScrollOffsetRef,
    measurementBatchRef,
    coverageSource,
    scrollRef,
    busyRef: scrollbarBusyRef,
    originRangeRef: scrollbarOriginRangeRef,
    onReleased: () => {
      setScrollRevision((revision) => revision + 1);
      flushPreparedHomeHeights();
      reconcileAfterScrollbarRef.current?.();
    },
    onRequested: setScrollbarPreparationSequence,
    atomicScroll: Platform.OS === "android" && supportsNativeScrollCorrection && supportsNativeMountedCellCoverage,
    directScrollWhenSettled: supportsNativeMomentumStop,
    nativeScrollOffset,
    stageOffset: (offset) => {
      // 明示した移動先は補正前の論理座標。先頭clampで準備帯と実表示帯をずらさない。
      correctionDebtRef.current = 0;
      setCorrectionDebt(0);
      setNativeRebase((current) => ({ sequence: current.sequence + 1, offset, relative: false }));
    },
    cancelStage: () => {
      setNativeRebase((current) => ({ sequence: current.sequence + 1, offset: 0, relative: false, cancelled: true }));
    },
  });
  const visibleRangeReady = isVisibleRangeLaidOut(laidOutRanges, visibleRange);
  useLayoutEffect(() => {
    committedScrollToStartKeyRef.current = scrollToStartKey;
    if (resetOffset === null) return;
    cancelScrollbarPreparation();
    if (correctionFrameRef.current !== null) cancelAnimationFrame(correctionFrameRef.current);
    correctionFrameRef.current = null;
    if (dragEndFrameRef.current !== null) cancelAnimationFrame(dragEndFrameRef.current);
    dragEndFrameRef.current = null;
    scrollActiveRef.current = false;
    scrollMotionRef.current = { offset: resetOffset, time: 0, velocity: 0 };
    scrollOffsetRef.current = resetOffset;
    physicalScrollOffsetRef.current = resetOffset;
    correctionDebtRef.current = 0;
    setCorrectionDebt(0);
    if (searchStartPending) setRetainedItemKeys([]);
    if (Platform.OS === "android" && supportsNativeScrollCorrection) {
      setNativeRebase((current) => ({ sequence: current.sequence + 1, offset: resetOffset, relative: false }));
    } else scrollRef.current?.scrollTo({ y: resetOffset, animated: false });
  }, [cancelScrollbarPreparation, resetOffset, scrollRef, scrollToStartKey, searchStartPending]);
  useLayoutEffect(() => {
    if (!isThreadLayoutTraceEnabled()) return;
    traceThreadLayout("board-range-commit", {
      laidOutItemCount: countBoardVirtualizedItems(laidOutRanges),
      laidOutRangeCount: laidOutRanges.length,
      mountedItemCount: countBoardVirtualizedItems(mountRanges),
      priorityAheadDistance: priorityAheadDistance,
      priorityEnd: priorityRange.end,
      priorityStart: priorityRange.start,
      rangeEnd: range.end,
      rangeStart: range.start,
      requestId: rangeRequestIdRef.current,
      requestedItemCount: countBoardVirtualizedItems(requestedRenderRanges),
      visibleEnd: visibleRange.end,
      visibleRangeReady,
      visibleStart: visibleRange.start,
    });
  }, [
    laidOutRanges,
    mountRanges,
    priorityAheadDistance,
    priorityRange.end,
    priorityRange.start,
    range.end,
    range.start,
    requestedRenderRanges,
    visibleRange.end,
    visibleRange.start,
    visibleRangeReady,
  ]);
  const renderRanges = mountRanges.map(({ start, end }) => ({ start, end: end + 1 }));
  const resolvePlaceholderCoverage = (ranges: { start: number; end: number }[]) => {
    const rawPlaceholderCoverage = getBoardPlaceholderCoverage(
      layout,
      ranges.map(({ start, end }) => ({ start, end: end + 1 })),
    );
    return {
      contentEnd: rawPlaceholderCoverage.contentEnd - correctionDebt,
      ranges: rawPlaceholderCoverage.ranges.map(({ start, end }) => ({
        start: start - correctionDebt,
        end: end - correctionDebt,
      })),
    };
  };
  const scrollbar = getBoardScrollbarMetrics(layout.totalHeight, viewportHeight, renderOffset);
  /** つまみの寸法と位置を同じUI処理で反映し、操作中の位置は指に任せる。 */
  const syncScrollbarMetrics = useCallback(
    (debt: number, maxOffset: number, travel: number, height: number, top: number) => {
      "worklet";
      nativeCorrectionDebt.set(debt);
      nativeMaximumScrollOffset.set(maxOffset);
      nativeMaximumThumbTravel.set(travel);
      nativeThumbHeight.set(height);
      if (!nativeDragging.get() && !nativeScrollbarPreparing.get()) nativeThumbTop.set(top);
    },
    [
      nativeCorrectionDebt,
      nativeMaximumScrollOffset,
      nativeMaximumThumbTravel,
      nativeThumbHeight,
      nativeDragging,
      nativeScrollbarPreparing,
      nativeThumbTop,
    ],
  );
  useEffect(() => {
    const metrics = [
      correctionDebt,
      scrollbar.maxScrollOffset,
      Math.max(0, viewportHeight - scrollbar.thumbHeight),
      scrollbar.thumbHeight,
      scrollbar.thumbTop,
    ] as const;
    if (Platform.OS === "android") scheduleOnUI(syncScrollbarMetrics, ...metrics);
    else syncScrollbarMetrics(...metrics);
  }, [
    correctionDebt,
    scrollbar.maxScrollOffset,
    scrollbar.thumbHeight,
    scrollbar.thumbTop,
    syncScrollbarMetrics,
    viewportHeight,
  ]);

  /** 描画補正を物理offsetへ移し、行高計測による命令スクロールを慣性終了まで遅らせる。 */
  const reconcileCorrectionDebt = useCallback(() => {
    if (correctionFrameRef.current !== null) cancelAnimationFrame(correctionFrameRef.current);
    correctionFrameRef.current = null;
    if (scrollActiveRef.current || scrollbarBusyRef.current) return;
    const debt = correctionDebtRef.current;
    if (Math.abs(debt) < 0.5) return;
    // 計測直後は次のスクロール通知がまだないため、実位置に最新の補正量を加える。
    const nextOffset = Math.min(scrollbar.maxScrollOffset, Math.max(0, physicalScrollOffsetRef.current + debt));
    scrollOffsetRef.current = nextOffset;
    correctionDebtRef.current = 0;
    setCorrectionDebt(0);
    if (Platform.OS === "android" && supportsNativeScrollCorrection) {
      // セルの変位解除と同じFabric描画前に絶対位置を確定し、1フレームの原点ずれを避ける。
      setNativeRebase((current) => ({ sequence: current.sequence + 1, offset: nextOffset, relative: false }));
    } else scrollRef.current?.scrollTo({ y: nextOffset, animated: false });
  }, [scrollbar.maxScrollOffset, scrollRef]);

  /** 操作中でなければ同一描画周期の行高計測をまとめて確定する。 */
  const scheduleCorrectionReconcile = useCallback(() => {
    if (scrollActiveRef.current || scrollbarBusyRef.current || correctionFrameRef.current !== null) return;
    correctionFrameRef.current = requestAnimationFrame(() => {
      correctionFrameRef.current = null;
      if (!scrollActiveRef.current && !scrollbarBusyRef.current) reconcileCorrectionDebt();
    });
  }, [reconcileCorrectionDebt]);
  useLayoutEffect(() => {
    reconcileAfterScrollbarRef.current = scheduleCorrectionReconcile;
  });

  useEffect(
    () => () => {
      if (correctionFrameRef.current !== null) cancelAnimationFrame(correctionFrameRef.current);
      if (dragEndFrameRef.current !== null) cancelAnimationFrame(dragEndFrameRef.current);
    },
    [],
  );

  /** 描画帯の移動時または操作終了時だけ、直近表示行を再利用用LRUへ反映する。 */
  const retainVisibleItems = useCallback(
    (visible: Readonly<{ start: number; end: number }>) => {
      const visibleKeys = items.slice(visible.start, visible.end).map((item) => item.key);
      setRetainedItemKeys((current) => {
        const next = updateRetainedItemKeys(
          current.filter((key) => itemIndexByKey.has(key)),
          visibleKeys,
          (key) => {
            const index = itemIndexByKey.get(key) ?? -1;
            return index < 0 ? undefined : layout.heights[index];
          },
          viewportHeight * (scrollbarBusyRef.current ? SCROLLBAR_RETAINED_VIEWPORT_BUDGET : RETAINED_VIEWPORT_BUDGET),
          scrollbarBusyRef.current ? SCROLLBAR_RETAINED_ITEM_LIMIT : RETAINED_ITEM_LIMIT,
        );
        return current.length === next.length && current.every((key, index) => key === next[index]) ? current : next;
      });
    },
    [itemIndexByKey, items, layout.heights, viewportHeight],
  );

  const updateScrollOffset = useCallback(
    (nextOffset: number, uiTimestamp: number) => {
      const now = performance.now();
      const velocity = getVirtualizedScrollVelocity(scrollMotionRef.current, nextOffset, uiTimestamp);
      scrollMotionRef.current = { offset: nextOffset, time: uiTimestamp, velocity };
      scrollOffsetRef.current = nextOffset + correctionDebtRef.current;
      const logicalOffset = scrollOffsetRef.current;
      const visible = getBoardVirtualizedRange(layout, logicalOffset, viewportHeight, 0);
      const lastTracedVisibleRange = lastTracedVisibleRangeRef.current;
      if (
        isThreadLayoutTraceEnabled() &&
        (visible.start !== lastTracedVisibleRange.start || visible.end !== lastTracedVisibleRange.end)
      ) {
        lastTracedVisibleRangeRef.current = visible;
        traceThreadLayout("board-scroll-sample", {
          offset: Math.round(logicalOffset * 10) / 10,
          rangeEnd: renderRangeRef.current.end,
          rangeStart: renderRangeRef.current.start,
          uiToJsMs: Math.round(Math.max(0, now - uiTimestamp) * 10) / 10,
          velocity: Math.round(scrollMotionRef.current.velocity * 1_000) / 1_000,
          visibleEnd: visible.end,
          visibleRangeReady: isVisibleRangeLaidOut(coverageSource.getSnapshot(), visible),
          visibleStart: visible.start,
        });
      }
      const nextAdaptiveDistance = getAdaptiveVirtualizedDrawDistance(
        Math.max(OVERSCAN_DISTANCE, viewportHeight * HOME_SCROLL_RESERVE_VIEWPORTS),
        viewportHeight,
        scrollMotionRef.current.velocity,
      );
      const desiredRange = getBoardVirtualizedRange(layout, logicalOffset, viewportHeight, nextAdaptiveDistance);
      const nextPriorityAheadDistance = getBoardPriorityAheadDistance(
        viewportHeight,
        nextAdaptiveDistance.direction < 0 ? nextAdaptiveDistance.before : nextAdaptiveDistance.after,
      );
      const nextPriorityRange = getBoardDirectionalPriorityRange(
        layout,
        logicalOffset,
        viewportHeight,
        nextAdaptiveDistance.direction,
        nextPriorityAheadDistance,
      );
      const directionalDistance =
        nextAdaptiveDistance.direction < 0 ? nextAdaptiveDistance.before : nextAdaptiveDistance.after;
      const minimumReserve = getBoardVirtualizedWindowMinimumReserve(
        OVERSCAN_DISTANCE,
        viewportHeight,
        directionalDistance,
      );
      const nextRange = resolveBoardVirtualizedWindowRange({
        currentRange: renderRangeRef.current,
        direction: nextAdaptiveDistance.direction,
        layout,
        minimumReserve,
        nextRange: desiredRange,
        scrollOffset: logicalOffset,
        viewportHeight,
      });
      const visibleMount = { start: visible.start, end: visible.end - 1 };
      const needsPreparation =
        Platform.OS === "android" &&
        (scrollbarBusyRef.current || (scrollActiveRef.current && !nativeDragging.get())) &&
        needsVirtualizedPreparation({
          laidOutRange: laidOutCoverageRef.current?.getLaidOutRange(visibleMount, renderModelRef.current.id) ?? null,
          direction: nextAdaptiveDistance.direction,
          logicalOffset,
          viewportHeight,
          minimumReserve,
          itemCount: items.length,
          getItemStartOffset: (index) => layout.offsets[index] ?? 0,
          getItemEndOffset: (index) => (layout.offsets[index] ?? 0) + (layout.heights[index] ?? 0),
        });
      const previousPreparation = preparationRequestRef.current;
      const preparationChanged =
        needsPreparation &&
        (previousPreparation.modelId !== renderModelRef.current.id ||
          previousPreparation.direction !== nextAdaptiveDistance.direction ||
          !areBoardVirtualizedRangesEqual(previousPreparation, visible));
      if (!areBoardVirtualizedRangesEqual(renderRangeRef.current, nextRange) || preparationChanged) {
        preparationRequestRef.current = {
          ...visible,
          direction: nextAdaptiveDistance.direction,
          modelId: renderModelRef.current.id,
        };
        const previousRange = renderRangeRef.current;
        renderRangeRef.current = nextRange;
        rangeRequestIdRef.current += 1;
        traceThreadLayout("board-range-request", {
          nextEnd: nextRange.end,
          nextStart: nextRange.start,
          offset: Math.round(logicalOffset * 10) / 10,
          previousEnd: previousRange.end,
          previousStart: previousRange.start,
          priorityAheadDistance: nextPriorityAheadDistance,
          priorityEnd: nextPriorityRange.end,
          priorityStart: nextPriorityRange.start,
          requestId: rangeRequestIdRef.current,
          uiToJsMs: Math.round(Math.max(0, now - uiTimestamp) * 10) / 10,
          visibleEnd: visible.end,
          visibleStart: visible.start,
        });
        setScrollRevision((revision) => revision + 1);
        // 通過中の行を毎回保持すると、描画帯の更新と競合する。停止時は通常どおり現在の行を残す。
        if (
          Platform.OS !== "android" ||
          scrollbarBusyRef.current ||
          !scrollActiveRef.current ||
          !isFastBoardScroll(velocity, viewportHeight)
        ) {
          retainVisibleItems(visible);
        }
      }
    },
    [coverageSource, items.length, layout, nativeDragging, retainVisibleItems, viewportHeight],
  );
  updateScrollOffsetRef.current = updateScrollOffset;
  const acknowledgeScrollDispatchRef = useRef<((processedSequence: number) => void) | null>(null);

  /** UIから届いた一件を処理し、処理中に更新された最新位置の有無をUIへ返す。 */
  const dispatchScrollOffset = useCallback((nextOffset: number, uiTimestamp: number, sequence: number) => {
    physicalScrollOffsetRef.current = nextOffset;
    if (!scrollbarBusyRef.current) updateScrollOffsetRef.current?.(nextOffset, uiTimestamp);
    const acknowledgeScrollDispatch = acknowledgeScrollDispatchRef.current;
    if (acknowledgeScrollDispatch) scheduleOnUI(acknowledgeScrollDispatch, sequence);
  }, []);

  /** RN側の処理中に位置が進んだ場合だけ、中間値を捨てて最新位置を再送する。 */
  const acknowledgeScrollDispatch = useCallback(
    (processedSequence: number) => {
      "worklet";
      const latestSequence = nativeLatestScrollSequence.get();
      if (latestSequence === processedSequence) {
        nativeScrollDispatchPending.set(false);
        return;
      }
      scheduleOnRN(
        dispatchScrollOffset,
        nativeLatestScrollOffset.get(),
        nativeLatestScrollTimestamp.get(),
        latestSequence,
      );
    },
    [
      dispatchScrollOffset,
      nativeLatestScrollOffset,
      nativeLatestScrollSequence,
      nativeLatestScrollTimestamp,
      nativeScrollDispatchPending,
    ],
  );
  acknowledgeScrollDispatchRef.current = acknowledgeScrollDispatch;

  const retainCurrentVisibleItems = useCallback(() => {
    retainVisibleItems(getBoardVirtualizedRange(layout, scrollOffsetRef.current, viewportHeight, 0));
  }, [layout, retainVisibleItems, viewportHeight]);
  const nativeScrollHandler = useAnimatedScrollHandler({
    onScroll: (event) => {
      const nextOffset = Math.max(0, event.contentOffset.y);
      acknowledgeNativeScroll(nextOffset);
      const uiTimestamp = performance.now();
      if (!nativeDragging.get() && !nativeScrollbarPreparing.get()) {
        const maximumOffset = Math.max(1, nativeMaximumScrollOffset.get());
        const maximumTravel = nativeMaximumThumbTravel.get();
        const logicalOffset = nextOffset + nativeCorrectionDebt.get();
        nativeThumbTop.set(Math.min(maximumTravel, (logicalOffset / maximumOffset) * maximumTravel));
      }
      const sequence = nativeLatestScrollSequence.get() + 1;
      nativeLatestScrollOffset.set(nextOffset);
      nativeLatestScrollTimestamp.set(uiTimestamp);
      nativeLatestScrollSequence.set(sequence);
      if (!nativeScrollDispatchPending.get()) {
        nativeScrollDispatchPending.set(true);
        scheduleOnRN(dispatchScrollOffset, nextOffset, uiTimestamp, sequence);
      }
    },
  });

  const reconcileAfterMeasurementRef = useRef(scheduleCorrectionReconcile);
  useLayoutEffect(() => {
    reconcileAfterMeasurementRef.current = scheduleCorrectionReconcile;
  });
  /** 関数参照を保持し、最新の世代・観測高を使って有効な差分だけstateと補正へ反映する。 */
  const onItemLayout = useCallback((key: string, index: number, modelId: number, event: ItemLayoutMeasurement) => {
    const nextHeight = event.nativeEvent.layout.height;
    const measurement = measurementsRef.current?.observe(key, index, modelId, nextHeight);
    if (!measurement) return;
    const { offsets, totalHeight } = liveLayoutRef.current.layout;
    const nextDebt = resolveBoardHeightCorrection(
      correctionDebtRef.current,
      offsets[index + 1] ?? totalHeight,
      scrollbarBusyRef.current ? physicalScrollOffsetRef.current + correctionDebtRef.current : scrollOffsetRef.current,
      measurement.delta,
    );
    if (nextDebt !== correctionDebtRef.current) {
      correctionDebtRef.current = nextDebt;
    }
    measurementBatchRef.current?.enqueue(key, modelId, nextHeight);
    if (scrollbarBusyRef.current && !measurementFlushQueuedRef.current) {
      measurementFlushQueuedRef.current = true;
      queueMicrotask(() => {
        measurementFlushQueuedRef.current = false;
        measurementBatchRef.current?.flush();
      });
    }
  }, []);

  const nativeThumbPanGesture = useMemo(
    () =>
      Gesture.Pan()
        .maxPointers(1)
        .activeOffsetY([-NATIVE_THUMB_DRAG_ACTIVATION_DISTANCE, NATIVE_THUMB_DRAG_ACTIVATION_DISTANCE])
        .failOffsetX([-NATIVE_HORIZONTAL_GESTURE_CANCEL_DISTANCE, NATIVE_HORIZONTAL_GESTURE_CANCEL_DISTANCE])
        .shouldCancelWhenOutside(false)
        .onBegin((event) => {
          nativeDragStartPageY.set(event.absoluteY);
          nativeDragActive.set(false);
          const currentThumbTop = nativeThumbTop.get();
          const thumbHeight = nativeThumbHeight.get();
          const startedOnThumb = event.y >= currentThumbTop && event.y <= currentThumbTop + thumbHeight;
          nativeDragStartThumbTop.set(
            startedOnThumb
              ? currentThumbTop
              : Math.min(nativeMaximumThumbTravel.get(), Math.max(0, event.y - thumbHeight / 2)),
          );
        })
        .onStart(() => {
          scheduleOnRN(stopScrollbarMomentum);
          nativeDragActive.set(true);
          nativeDragging.set(true);
          const travel = Math.max(1, nativeMaximumThumbTravel.get());
          const startThumbTop = nativeDragStartThumbTop.get();
          nativeThumbTop.set(startThumbTop);
          scrollTo(scrollRef, 0, nativeScrollOffset.get(), false);
          requestScrollbarScroll((startThumbTop / travel) * nativeMaximumScrollOffset.get(), true);
        })
        .onUpdate((event) => {
          const travel = Math.max(1, nativeMaximumThumbTravel.get());
          const nextThumbTop = Math.min(
            travel,
            Math.max(0, nativeDragStartThumbTop.get() + event.absoluteY - nativeDragStartPageY.get()),
          );
          nativeThumbTop.set(nextThumbTop);
          requestScrollbarScroll((nextThumbTop / travel) * nativeMaximumScrollOffset.get());
        })
        .onFinalize((event) => {
          if (!nativeDragActive.get()) return;
          nativeDragActive.set(false);
          const travel = Math.max(1, nativeMaximumThumbTravel.get());
          const nextThumbTop = Math.min(
            travel,
            Math.max(0, nativeDragStartThumbTop.get() + event.absoluteY - nativeDragStartPageY.get()),
          );
          nativeThumbTop.set(nextThumbTop);
          requestScrollbarScroll((nextThumbTop / travel) * nativeMaximumScrollOffset.get(), true, true);
          nativeDragging.set(false);
        }),
    [
      nativeDragActive,
      nativeDragStartPageY,
      nativeDragging,
      nativeDragStartThumbTop,
      nativeMaximumScrollOffset,
      nativeMaximumThumbTravel,
      nativeThumbHeight,
      nativeThumbTop,
      nativeScrollOffset,
      requestScrollbarScroll,
      stopScrollbarMomentum,
      scrollRef,
    ],
  );
  const nativeTrackTapGesture = useMemo(
    () =>
      Gesture.Tap()
        .enabled(scrollbarSettings.threadScrollbarTrackTapEnabled)
        .maxDistance(scrollbarSettings.threadScrollbarStationaryTouchSlop)
        .maxDeltaX(NATIVE_HORIZONTAL_GESTURE_CANCEL_DISTANCE)
        .onEnd((event) => {
          const currentThumbTop = nativeThumbTop.get();
          if (event.y >= currentThumbTop && event.y <= currentThumbTop + nativeThumbHeight.get()) return;
          scheduleOnRN(stopScrollbarMomentum);
          const travel = Math.max(1, nativeMaximumThumbTravel.get());
          const nextThumbTop = Math.min(travel, Math.max(0, event.y - nativeThumbHeight.get() / 2));
          nativeThumbTop.set(nextThumbTop);
          scrollTo(scrollRef, 0, nativeScrollOffset.get(), false);
          requestScrollbarScroll((nextThumbTop / travel) * nativeMaximumScrollOffset.get(), true, true);
        }),
    [
      nativeMaximumScrollOffset,
      nativeMaximumThumbTravel,
      nativeThumbHeight,
      nativeThumbTop,
      scrollbarSettings.threadScrollbarStationaryTouchSlop,
      scrollbarSettings.threadScrollbarTrackTapEnabled,
      nativeScrollOffset,
      requestScrollbarScroll,
      stopScrollbarMomentum,
      scrollRef,
    ],
  );
  const nativeScrollbarGesture = useMemo(
    () => Gesture.Exclusive(nativeThumbPanGesture, nativeTrackTapGesture),
    [nativeThumbPanGesture, nativeTrackTapGesture],
  );
  const nativeThumbStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: nativeThumbTop.get() }],
  }));

  const scrollContent =
    items.length === 0 && !prepareScrollView ? (
      <View onLayout={(event) => setViewportWidth(event.nativeEvent.layout.width)} style={styles.emptyContent}>
        {emptyComponent}
      </View>
    ) : (
      <View onLayout={(event) => setViewportWidth(event.nativeEvent.layout.width)} style={styles.scroller}>
        {Platform.OS === "android" ? (
          <LaidOutScrollPlaceholder
            scrollViewRef={scrollRef}
            mountedCellContainerRef={mountedCellContainerRef}
            useMountedCellCoverage={fastScroll && supportsNativeMountedCellCoverage}
            textPreview={textPreview}
            previewModelKey={renderModelId}
            previewGeometry={previewGeometry}
            source={coverageSource}
            resolveCoverage={resolvePlaceholderCoverage}
            nativeOffset={nativeScrollOffset}
            viewportHeight={viewportHeight}
            correctionSequence={nativeRebase.sequence}
            correctionOffset={nativeRebase.offset}
            correctionRelative={nativeRebase.relative}
            correctionStopsMomentum
            stopMomentumSequence={stopMomentumSequence}
            rebaseCorrection={!nativeRebase.cancelled}
          />
        ) : null}
        <Reanimated.ScrollView
          ref={scrollRef}
          bounces
          onScroll={nativeScrollHandler}
          onMomentumScrollBegin={() => {
            if (dragEndFrameRef.current !== null) cancelAnimationFrame(dragEndFrameRef.current);
            dragEndFrameRef.current = null;
            scrollActiveRef.current = true;
          }}
          onMomentumScrollEnd={() => {
            scrollActiveRef.current = false;
            retainCurrentVisibleItems();
            flushPreparedHomeHeights();
            reconcileCorrectionDebt();
          }}
          onScrollBeginDrag={() => {
            cancelScrollbarPreparation();
            if (dragEndFrameRef.current !== null) cancelAnimationFrame(dragEndFrameRef.current);
            dragEndFrameRef.current = null;
            scrollActiveRef.current = true;
            if (correctionFrameRef.current !== null) cancelAnimationFrame(correctionFrameRef.current);
            correctionFrameRef.current = null;
          }}
          onScrollEndDrag={() => {
            // momentum開始はdrag終了の直後に届くため、1描画周期だけ待って非慣性操作だけを確定する。
            if (dragEndFrameRef.current !== null) cancelAnimationFrame(dragEndFrameRef.current);
            dragEndFrameRef.current = requestAnimationFrame(() => {
              dragEndFrameRef.current = null;
              scrollActiveRef.current = false;
              retainCurrentVisibleItems();
              flushPreparedHomeHeights();
              reconcileCorrectionDebt();
            });
          }}
          refreshControl={
            onRefresh ? (
              <RefreshControl
                refreshing={refreshing}
                onRefresh={onRefresh}
                colors={refreshColors ? [...refreshColors] : undefined}
                progressBackgroundColor={refreshProgressBackgroundColor}
                tintColor={refreshTintColor}
              />
            ) : undefined
          }
          scrollEventThrottle={SCROLL_EVENT_THROTTLE}
          removeClippedSubviews={false}
          scrollViewOffset={Platform.OS === "android" ? nativeScrollOffset : undefined}
          showsVerticalScrollIndicator={false}
          style={styles.scrollView}
          contentContainerStyle={
            Platform.OS === "web" && historySwipeEnabled ? WEB_HISTORY_SWIPE_SCROLL_STYLE : undefined
          }
        >
          <View
            ref={supportsNativeMountedCellCoverage ? mountedCellContainerRef : undefined}
            collapsable={supportsNativeMountedCellCoverage ? false : undefined}
            style={{ height: Math.max(viewportHeight, layout.totalHeight - correctionDebt) }}
          >
            {renderRanges.flatMap((renderRange) =>
              items.slice(renderRange.start, renderRange.end).map((item, relativeIndex) => {
                const index = renderRange.start + relativeIndex;
                return (
                  <HomeVirtualizedCell
                    key={item.key}
                    acknowledgeItemLayout={acknowledgeItemLayout}
                    correctionDebt={correctionDebt}
                    expectedHeight={layout.heights[index]}
                    stableMountHeight={measuredHeights.get(item.key)}
                    stabilizeItemHeight={stabilizeItemHeight}
                    naturalFlow={preparingThreadStart && correctionDebt === 0 && renderRange.start === 0}
                    index={index}
                    item={item}
                    layoutOffset={layout.offsets[index]}
                    onItemLayout={onItemLayout}
                    renderItem={renderItem}
                    renderModelId={renderModelId}
                  />
                );
              }),
            )}
          </View>
        </Reanimated.ScrollView>
      </View>
    );
  const visibleRangeHeight = layout.totalHeight > 0 ? (viewportHeight * viewportHeight) / layout.totalHeight : 0;
  const expandedThumb = visibleRangeHeight < scrollbar.thumbHeight;
  const scrollbarTrack = scrollbarSettings.threadScrollbarEnabled ? (
    <GestureDetector gesture={nativeScrollbarGesture}>
      <View
        accessibilityElementsHidden={!scrollbar.visible}
        accessibilityLabel="一覧スクロールバー"
        accessibilityRole="adjustable"
        importantForAccessibility={scrollbar.visible ? "auto" : "no-hide-descendants"}
        style={[styles.track, isDark && styles.trackDark, { width: scrollbarSettings.threadScrollbarWidth }]}
      >
        {scrollbar.visible ? (
          <Reanimated.View
            style={[
              styles.thumb,
              getScrollbarThumbStyle(isDark, expandedThumb),
              { height: scrollbar.thumbHeight },
              nativeThumbStyle,
            ]}
          >
            {expandedThumb && <ScrollbarVisibleRange height={visibleRangeHeight} isDark={isDark} />}
          </Reanimated.View>
        ) : null}
      </View>
    </GestureDetector>
  ) : null;

  return (
    <View
      onLayout={(event) => {
        setViewportHeight(event.nativeEvent.layout.height);
      }}
      style={styles.container}
    >
      {scrollbarSettings.threadScrollbarSide === "left" ? scrollbarTrack : null}
      {scrollContent}
      {scrollbarSettings.threadScrollbarSide === "right" ? scrollbarTrack : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, minHeight: 0, flexDirection: "row" },
  emptyContent: { flex: 1, minWidth: 0 },
  scroller: { flex: 1 },
  scrollView: { flex: 1 },
  track: {
    position: "relative",
    overflow: "hidden",
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderLeftColor: "#cbd5e1",
    backgroundColor: "#f8fafc",
  },
  trackDark: { borderColor: "#303846", backgroundColor: "#11161f" },
  thumb: {
    position: "absolute",
    right: 2,
    left: 2,
    minHeight: 24,
  },
});
