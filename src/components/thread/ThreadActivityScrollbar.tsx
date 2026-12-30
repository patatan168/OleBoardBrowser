/** レス一覧とスクロールつまみの位置を同期し、連続入力を一覧へ配信する。 */
import { requireNativeView, requireOptionalNativeModule } from "expo";
import {
  type ComponentClass,
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  type AccessibilityActionEvent,
  type GestureResponderEvent,
  type LayoutChangeEvent,
  type NativeSyntheticEvent,
  PanResponder,
  type PanResponderGestureState,
  PixelRatio,
  Platform,
  StyleSheet,
  View,
  type ViewProps,
  type ViewStyle,
} from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Reanimated, {
  cancelAnimation,
  runOnJS,
  useAnimatedProps,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { createSynchronizable, scheduleOnUI } from "react-native-worklets";
import { getScrollbarThumbStyle, ScrollbarVisibleRange } from "@/components/common/ScrollbarThumb";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import type { ThreadScrollbarSide } from "@/functions/settings/interactionSettings";
import type { ThreadActivityBin } from "@/functions/thread/threadActivity";
import { isThreadLayoutTraceEnabled, traceThreadLayout } from "@/functions/thread/threadLayoutTrace";
import type { ThreadLinkMarker } from "@/functions/thread/threadLinkMarkers";
import {
  getThreadScrollbarCurrentIndex,
  getThreadScrollbarDragDistance,
  getThreadScrollbarThumbHeight,
  getThreadScrollbarThumbProgress,
  snapThreadScrollbarThumbTop,
} from "@/functions/thread/threadScrollbar";
import { supportsNativeScrollCorrection } from "./NativeThreadScrollPlaceholder";
import { ThreadActivityGraph, type ThreadPostMarker, type ThreadReferenceMarker } from "./ThreadActivityGraph";

const MIN_THUMB_VISUAL_HEIGHT = 24;
const TRACK_BACKGROUND_COLOR = "#f8fafc";
const TRACK_DARK_BACKGROUND_COLOR = "#11161f";
const MIN_THUMB_TOUCH_HEIGHT = 36;
const ACCESSIBILITY_SCROLL_STEP = 0.1;
const THUMB_FOLLOW_DURATION = 65;
const SMALL_THREAD_SMOOTHING_MAX_RESPONSES = 50;
const ANDROID_DRAG_SETTLE_DURATION = 160;
const NATIVE_STATIONARY_JUMP_DELAY = 160;
const NATIVE_THUMB_DRAG_ACTIVATION_DISTANCE = 6;
const THUMB_TOUCH_SLOP = 8;
const NATIVE_VERTICAL_DRAG_SLOP_MARGIN = 2;
const NATIVE_HORIZONTAL_GESTURE_CANCEL_DISTANCE = 10;
const COALESCE_NATIVE_THUMB_COMMANDS = Platform.OS === "android" && supportsNativeScrollCorrection;
const SCROLLBAR_LIST_DISPATCH_INTERVAL_MS = COALESCE_NATIVE_THUMB_COMMANDS ? 16 : 32;
const THUMB_CATCH_UP_MS = 48;
const THUMB_AFTER_SCROLL_MS = 16;
const DISTANT_THUMB_PREVIEW_MS = 64;
type OwnedThumbSample = { tag: number; generation: number; distant?: boolean };
type NativeThumbEvent = NativeSyntheticEvent<{ top: number } & OwnedThumbSample>;
type NativeThumbProps = ViewProps & {
  idleTop?: number;
  onDragStart: (event: NativeThumbEvent) => void;
  onDragMove: (event: NativeThumbEvent) => void;
  onDragEnd: (event: NativeThumbEvent) => void;
};
const ownedThumbModule =
  Platform.OS === "android"
    ? requireOptionalNativeModule<{
        supportsOwnedThumb?: boolean;
        takeOwnedThumbTop?: (tag: number, generation: number) => number | null;
      }>("AndroidScrollPlaceholder")
    : null;
const supportsOwnedThumb =
  ownedThumbModule?.supportsOwnedThumb === true && typeof ownedThumbModule.takeOwnedThumbTop === "function";
const AndroidThreadThumb = supportsOwnedThumb
  ? Reanimated.createAnimatedComponent(
      requireNativeView<NativeThumbProps>(
        "AndroidScrollPlaceholder",
        "AndroidThreadThumbView",
      ) as ComponentClass<NativeThumbProps>,
    )
  : null;
const WEB_TRACK_STYLE: ViewStyle & { touchAction?: "none" } =
  Platform.OS === "web" ? { cursor: "pointer", touchAction: "none", userSelect: "none" as const } : {};
const WEB_DRAG_PREVENTION_PROPS =
  Platform.OS === "web"
    ? {
        draggable: false,
        onDragStart: (event: { preventDefault: () => void }) => event.preventDefault(),
      }
    : {};

type ResponseScrollMetrics = {
  centerVisibleIndex?: number;
  contentHeight: number;
  firstVisibleIndex: number;
  lastVisibleIndex: number;
  scrollOffset: number;
  totalCount: number;
  viewportHeight: number;
};

type PendingResponseScrollMetrics = ResponseScrollMetrics | (() => ResponseScrollMetrics | undefined);

export type ThreadActivityScrollbarHandle = {
  updateResponseMetrics: (metrics: PendingResponseScrollMetrics, fromScroll?: boolean) => void;
};

type Props = {
  width: number;
  autoScrolling?: boolean;
  side: ThreadScrollbarSide;
  positionKey: string;
  positionReady: boolean;
  trackTapEnabled: boolean;
  stationaryTouchSlop: number;
  activityBins: readonly ThreadActivityBin[];
  postMarkers?: readonly ThreadPostMarker[];
  linkMarkers?: readonly ThreadLinkMarker[];
  markerUpdateKey?: object;
  referenceMarkers: readonly ThreadReferenceMarker[];
  onInteractionStart?: () => void;
  onScrollToIndex: (index: number) => void;
  onDragEnd: (index: number) => void;
};

type NativeTouchState = {
  startPageX: number;
  startPageY: number;
  startTrackY: number;
  startedOnThumb: boolean;
  /** Androidの実際のつまみView内では、UIスレッドのPanに操作を任せる。 */
  startedOnNativeThumb?: boolean;
  horizontalGesture: boolean;
  dragging: boolean;
  jumped: boolean;
};

/** 数値を指定範囲内へ収める。 */
function clamp(value: number, minimum: number, maximum: number) {
  return Math.min(maximum, Math.max(minimum, value));
}

/** 一覧の実位置からつまみを算出できるメトリクスか判定する。 */
function hasResolvedThumbMetrics(metrics: ResponseScrollMetrics) {
  return (
    metrics.totalCount > 0 &&
    metrics.viewportHeight > 0 &&
    metrics.contentHeight > 0 &&
    Number.isFinite(metrics.scrollOffset) &&
    Number.isFinite(metrics.firstVisibleIndex) &&
    Number.isFinite(metrics.lastVisibleIndex)
  );
}

/** 戻る操作を想定し、縦移動より先に横へしきい値以上動いたか判定する。 */
function isHorizontalNavigationGesture(horizontalDistance: number, verticalDistance: number) {
  return horizontalDistance >= NATIVE_HORIZONTAL_GESTURE_CANCEL_DISTANCE && horizontalDistance > verticalDistance;
}

/** スクロールバー操作として受理する、縦優勢の移動か判定する。 */
function isVerticalScrollbarDrag(horizontalDistance: number, verticalDistance: number, activationDistance: number) {
  return verticalDistance >= activationDistance && verticalDistance > horizontalDistance;
}

/**
 * 投稿速度グラフを背景に持つ、マウス・タッチ両対応の縦スクロールバー。
 * 親から受け取ったスクロール値はAnimated.Valueへ反映し、一覧を再描画しない。
 */
export const ThreadActivityScrollbar = forwardRef<ThreadActivityScrollbarHandle, Props>(
  function ThreadActivityScrollbar(
    {
      width,
      autoScrolling = false,
      side,
      positionKey,
      positionReady,
      trackTapEnabled,
      stationaryTouchSlop,
      activityBins,
      postMarkers,
      linkMarkers,
      markerUpdateKey,
      referenceMarkers,
      onInteractionStart,
      onScrollToIndex,
      onDragEnd,
    },
    forwardedRef,
  ) {
    const { isDark } = useAppTheme();
    const scrollCallbacksRef = useRef({ onInteractionStart, onScrollToIndex, onDragEnd });
    // 親の可視位置更新でnative gestureを再構築せず、イベントは最新commitの処理へ渡す。
    useLayoutEffect(() => {
      scrollCallbacksRef.current = { onInteractionStart, onScrollToIndex, onDragEnd };
    }, [onInteractionStart, onScrollToIndex, onDragEnd]);
    const trackRef = useRef<React.ComponentRef<typeof View>>(null);
    const trackPageYRef = useRef<number | null>(null);
    const trackHeightRef = useRef(0);
    const metricsRef = useRef<ResponseScrollMetrics>({
      centerVisibleIndex: 0,
      contentHeight: 0,
      firstVisibleIndex: 0,
      lastVisibleIndex: 0,
      scrollOffset: 0,
      totalCount: 0,
      viewportHeight: 0,
    });
    const thumbTopRef = useRef(0);
    const thumbHeightRef = useRef(MIN_THUMB_VISUAL_HEIGHT);
    const dragStartThumbTopRef = useRef(0);
    const dragStartTouchPageYRef = useRef<number | null>(null);
    const dragTargetIndexRef = useRef(0);
    const draggingRef = useRef(false);
    const pendingMetricsRef = useRef<PendingResponseScrollMetrics | null>(null);
    const metricsFrameRef = useRef<number | null>(null);
    const pendingScrollIndexRef = useRef<number | null>(null);
    const nativeScrollRequestGenerationRef = useRef<number | null>(null);
    const ownedThumbSampleRef = useRef<OwnedThumbSample | null>(null);
    const lastDispatchedScrollIndexRef = useRef<number | null>(null);
    const scrollDispatchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const lastScrollDispatchAtRef = useRef(0);
    const scrolledSinceDispatchRef = useRef(false);
    const dragSettleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const stationaryJumpTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const nativeTouchRef = useRef<NativeTouchState | null>(null);
    const thumbTop = useSharedValue(0);
    const maximumThumbTravel = useSharedValue(0);
    const nativeDragStartThumbTop = useSharedValue(0);
    const nativeDragStartPageY = useSharedValue(0);
    const nativeDragActive = useSharedValue(false);
    const nativeDragGeneration = useSharedValue(0);
    const pendingNativeThumbTop = useSharedValue(0);
    const nativeThumbFrame = useSharedValue<number | null>(null);
    const [nativeThumbTopSample] = useState(() =>
      COALESCE_NATIVE_THUMB_COMMANDS ? createSynchronizable<number | null>(null) : null,
    );
    // nullの間はJavaScript側に配信待ちの要求が一つある。
    const nativeSampledThumbTop = useSharedValue<number | null>(0);
    const [trackSize, setTrackSize] = useState({ width: 0, height: 0 });
    const [rangeHeight, setRangeHeight] = useState<number | null>(null);
    const rangeHeightRef = useRef<number | null>(null);
    const [markerThumbHeight, setMarkerThumbHeight] = useState(MIN_THUMB_VISUAL_HEIGHT);
    const [resolvedThumbPositionKey, setResolvedThumbPositionKey] = useState<string | null>(null);
    const resolvedThumbPositionKeyRef = useRef<string | null>(null);
    const freshMetricsPositionKeyRef = useRef<string | null>(null);
    const positionKeyRef = useRef(positionKey);
    const positionReadyRef = useRef(positionReady);
    positionKeyRef.current = positionKey;
    positionReadyRef.current = positionReady;
    const thumbPositionResolved = positionReady && resolvedThumbPositionKey === positionKey;

    const lastThumbPixel = useRef<number | null>(null);
    const lastMaximumTravel = useRef<number | null>(null);

    /** 表示レス範囲から位置を、本文と表示領域の比率から高さを更新する。 */
    const updateThumb = useCallback(
      (smooth: boolean) => {
        const trackHeight = trackHeightRef.current;
        if (trackHeight <= 0 || !hasResolvedThumbMetrics(metricsRef.current)) return;
        const measuredThumbHeight = getThreadScrollbarThumbHeight(
          metricsRef.current.contentHeight,
          metricsRef.current.viewportHeight,
          trackHeight,
        );
        const proportionalHeight = (metricsRef.current.viewportHeight / metricsRef.current.contentHeight) * trackHeight;
        const range =
          measuredThumbHeight <= MIN_THUMB_VISUAL_HEIGHT && proportionalHeight < measuredThumbHeight
            ? PixelRatio.roundToNearestPixel(proportionalHeight)
            : null;
        if (rangeHeightRef.current !== range) {
          rangeHeightRef.current = range;
          setRangeHeight(range);
        }
        const heightChanged = Math.abs(thumbHeightRef.current - measuredThumbHeight) > 0.5;
        const nextThumbHeight = heightChanged ? measuredThumbHeight : thumbHeightRef.current;
        const maximumTravel = Math.max(0, trackHeight - nextThumbHeight);
        const nextThumbTop = getThreadScrollbarThumbProgress(metricsRef.current) * maximumTravel;
        thumbHeightRef.current = nextThumbHeight;
        thumbTopRef.current = nextThumbTop;
        if (lastMaximumTravel.current !== maximumTravel) {
          lastMaximumTravel.current = maximumTravel;
          maximumThumbTravel.set(maximumTravel);
        }
        if (heightChanged) setMarkerThumbHeight(nextThumbHeight);
        const resolvesInitialPosition =
          positionReadyRef.current &&
          freshMetricsPositionKeyRef.current === positionKeyRef.current &&
          resolvedThumbPositionKeyRef.current !== positionKeyRef.current;
        if (resolvesInitialPosition) {
          resolvedThumbPositionKeyRef.current = positionKeyRef.current;
          setResolvedThumbPositionKey(positionKeyRef.current);
        }

        // 長いスレッドでは描画先が同じ画素に留まる。進行中の追従を毎フレーム再始動しない。
        if (Platform.OS === "android") {
          const pixel = Math.round(nextThumbTop * PixelRatio.get());
          if (smooth && !heightChanged && !resolvesInitialPosition && lastThumbPixel.current === pixel) return;
          lastThumbPixel.current = pixel;
          // 自走中に1pxの移動をさらに分割すると、つまみの合成で本文の描画も遅れる。
          // 指で動かす座標と短いスレッドのばね追従は変えず、表示位置だけを画素に揃える。
          if (autoScrolling && smooth && metricsRef.current.totalCount > SMALL_THREAD_SMOOTHING_MAX_RESPONSES) {
            cancelAnimation(thumbTop);
            thumbTop.set(Math.min(maximumTravel, pixel / PixelRatio.get()));
            return;
          }
        }

        // 初回表示は確定座標へ即時配置し、非表示解除後に初期値から追従する動きを見せない。
        if (heightChanged || resolvesInitialPosition) {
          cancelAnimation(thumbTop);
          thumbTop.set(nextThumbTop);
          return;
        }

        if (smooth) {
          cancelAnimation(thumbTop);
          if (metricsRef.current.totalCount <= SMALL_THREAD_SMOOTHING_MAX_RESPONSES) {
            thumbTop.set(
              withSpring(nextThumbTop, {
                stiffness: 150,
                damping: 22,
                mass: 0.7,
                overshootClamping: true,
              }),
            );
            return;
          }
          thumbTop.set(withTiming(nextThumbTop, { duration: THUMB_FOLLOW_DURATION }));
        } else {
          cancelAnimation(thumbTop);
          thumbTop.set(nextThumbTop);
        }
      },
      [autoScrolling, maximumThumbTravel, thumbTop],
    );

    useLayoutEffect(() => {
      freshMetricsPositionKeyRef.current = positionReady ? positionKey : null;
      resolvedThumbPositionKeyRef.current = null;
      setResolvedThumbPositionKey(null);
    }, [positionKey, positionReady]);

    /** 親一覧から予約されたつまみ更新を破棄する。 */
    const cancelMetricsUpdate = useCallback(() => {
      lastThumbPixel.current = null;
      if (metricsFrameRef.current !== null) cancelAnimationFrame(metricsFrameRef.current);
      metricsFrameRef.current = null;
      pendingMetricsRef.current = null;
    }, []);

    /** 一覧から届いた最新の寸法と可視位置を反映する。 */
    const flushPendingMetrics = useCallback(() => {
      if (metricsFrameRef.current !== null) cancelAnimationFrame(metricsFrameRef.current);
      metricsFrameRef.current = null;
      const pendingMetrics = pendingMetricsRef.current;
      pendingMetricsRef.current = null;
      const nextMetrics = typeof pendingMetrics === "function" ? pendingMetrics() : pendingMetrics;
      if (pendingMetrics && !nextMetrics) return;
      if (nextMetrics) {
        freshMetricsPositionKeyRef.current = positionReadyRef.current ? positionKeyRef.current : null;
        metricsRef.current = nextMetrics;
        lastDispatchedScrollIndexRef.current = null;
      }
      updateThumb(true);
    }, [updateThumb]);

    /** 配信が済んだ座標を記録し、その間に進んだ指位置の通知を解禁する。 */
    const acknowledgeNativeThumbPosition = useCallback(
      (generation: number, top: number) => {
        "worklet";
        if (nativeDragGeneration.get() === generation) nativeSampledThumbTop.set(top);
      },
      [nativeDragGeneration, nativeSampledThumbTop],
    );

    /** 一覧を動かす直前にUI側の現在位置を読み、JSへ遅れて届いた途中位置を描画しない。 */
    const dispatchPendingScrollIndex = useCallback(() => {
      scrollDispatchTimerRef.current = null;
      const queuedIndex = pendingScrollIndexRef.current;
      const nativeGeneration = nativeScrollRequestGenerationRef.current;
      const ownedSample = ownedThumbSampleRef.current;
      ownedThumbSampleRef.current = null;
      pendingScrollIndexRef.current = null;
      nativeScrollRequestGenerationRef.current = null;
      if (queuedIndex === null) return;
      const maximumTravel = Math.max(1, trackHeightRef.current - thumbHeightRef.current);
      // 配信側がUIランタイムの実行待ちに入らないよう、入力が記録した最新の値だけを読む。
      const sampledTop = ownedSample
        ? (ownedThumbModule?.takeOwnedThumbTop?.(ownedSample.tag, ownedSample.generation) ?? null)
        : nativeThumbTopSample
          ? nativeThumbTopSample.getBlocking()
          : nativeDragActive.get()
            ? thumbTop.get()
            : null;
      if ((ownedSample || nativeGeneration !== null) && sampledTop === null) return;
      const nextIndex =
        sampledTop === null
          ? queuedIndex
          : (clamp(sampledTop, 0, maximumTravel) / maximumTravel) * Math.max(0, metricsRef.current.totalCount - 1);
      try {
        if (lastDispatchedScrollIndexRef.current === nextIndex) return;
        lastDispatchedScrollIndexRef.current = nextIndex;
        if (ownedSample) scrolledSinceDispatchRef.current = false;
        lastScrollDispatchAtRef.current = performance.now();
        if (isThreadLayoutTraceEnabled()) traceThreadLayout("thumb-dispatch", { queuedIndex, targetIndex: nextIndex });
        scrollCallbacksRef.current.onScrollToIndex(nextIndex);
      } finally {
        if (nativeGeneration !== null && sampledTop !== null)
          scheduleOnUI(acknowledgeNativeThumbPosition, nativeGeneration, sampledTop);
      }
    }, [acknowledgeNativeThumbPosition, nativeDragActive, nativeThumbTopSample, thumbTop]);

    /** 最新の一覧寸法を次のフレームで読み、つまみ操作中は離指まで計算と更新を保留する。 */
    const scheduleMetricsUpdate = useCallback(
      (metrics: PendingResponseScrollMetrics, fromScroll = false) => {
        if (fromScroll && draggingRef.current) {
          scrolledSinceDispatchRef.current = true;
          if (
            ownedThumbSampleRef.current &&
            !ownedThumbSampleRef.current.distant &&
            scrollDispatchTimerRef.current !== null
          ) {
            clearTimeout(scrollDispatchTimerRef.current);
            dispatchPendingScrollIndex();
          }
        }
        pendingMetricsRef.current = metrics;
        if (draggingRef.current || metricsFrameRef.current !== null) return;
        metricsFrameRef.current = requestAnimationFrame(() => {
          metricsFrameRef.current = null;
          if (!draggingRef.current) flushPendingMetrics();
        });
      },
      [dispatchPendingScrollIndex, flushPendingMetrics],
    );

    useImperativeHandle(
      forwardedRef,
      () => ({
        updateResponseMetrics: scheduleMetricsUpdate,
      }),
      [scheduleMetricsUpdate],
    );

    /** 実つまみは前の配置を待ち、遠くへ飛ぶときは途中位置の描画要求をまとめる。 */
    const scheduleScrollIndex = useCallback(
      (index: number) => {
        if (
          nativeScrollRequestGenerationRef.current === null &&
          ownedThumbSampleRef.current === null &&
          (pendingScrollIndexRef.current === index ||
            (lastDispatchedScrollIndexRef.current !== null &&
              Math.abs(lastDispatchedScrollIndexRef.current - index) < 0.01))
        )
          return;
        pendingScrollIndexRef.current = index;
        if (scrollDispatchTimerRef.current !== null) return;
        const elapsed = performance.now() - lastScrollDispatchAtRef.current;
        const sample = ownedThumbSampleRef.current;
        const last = lastDispatchedScrollIndexRef.current;
        if (sample && last !== null) {
          // 2画面以上飛ぶとセルをほぼ全て作り直す。指の追従はnativeへ任せ、
          // 本文だけ最新座標で描く。離指時はこの予約を破棄して最終位置を即時確定する。
          const { firstVisibleIndex, lastVisibleIndex } = metricsRef.current;
          const visibleCount = Math.max(8, lastVisibleIndex - firstVisibleIndex + 1);
          if (Math.abs(index - last) >= 2 * visibleCount && elapsed < DISTANT_THUMB_PREVIEW_MS) {
            sample.distant = true;
            scrollDispatchTimerRef.current = setTimeout(dispatchPendingScrollIndex, DISTANT_THUMB_PREVIEW_MS - elapsed);
            return;
          }
        }
        // 移動先の計算でも寸法通知は届く。実際のスクロール通知が来たときだけ次の配信を早める。
        // 通知が遅れた場合も、通常のタイマーと時間経過による即時配信は維持する。
        const catchUpAfter = scrolledSinceDispatchRef.current ? THUMB_AFTER_SCROLL_MS : THUMB_CATCH_UP_MS;
        if (ownedThumbSampleRef.current !== null && elapsed >= catchUpAfter) {
          dispatchPendingScrollIndex();
          return;
        }
        const interval =
          ownedThumbSampleRef.current &&
          !scrolledSinceDispatchRef.current &&
          lastDispatchedScrollIndexRef.current !== null
            ? THUMB_CATCH_UP_MS
            : SCROLLBAR_LIST_DISPATCH_INTERVAL_MS;
        const delay = Math.max(0, interval - elapsed);
        scrollDispatchTimerRef.current = setTimeout(dispatchPendingScrollIndex, delay);
      },
      [dispatchPendingScrollIndex],
    );

    /** 指を離した時は、フレーム待ちの最終位置を直ちに一覧へ反映する。 */
    const flushScrollIndex = useCallback(() => {
      if (scrollDispatchTimerRef.current !== null) clearTimeout(scrollDispatchTimerRef.current);
      dispatchPendingScrollIndex();
    }, [dispatchPendingScrollIndex]);

    useEffect(
      () => () => {
        cancelMetricsUpdate();
        if (scrollDispatchTimerRef.current !== null) clearTimeout(scrollDispatchTimerRef.current);
        if (dragSettleTimerRef.current !== null) clearTimeout(dragSettleTimerRef.current);
        if (stationaryJumpTimerRef.current !== null) clearTimeout(stationaryJumpTimerRef.current);
      },
      [cancelMetricsUpdate],
    );

    /** 最終スクロールイベントが届くまでAndroidの古い位置通知を無視する。 */
    const finishDrag = useCallback(
      (flushPreview = true) => {
        if (flushPreview) flushScrollIndex();
        else {
          if (scrollDispatchTimerRef.current !== null) clearTimeout(scrollDispatchTimerRef.current);
          scrollDispatchTimerRef.current = null;
          pendingScrollIndexRef.current = null;
        }
        const targetIndex = dragTargetIndexRef.current;
        traceThreadLayout("thumb-finish", { targetIndex });
        scrollCallbacksRef.current.onDragEnd(targetIndex);
        dragStartTouchPageYRef.current = null;
        if (dragSettleTimerRef.current !== null) clearTimeout(dragSettleTimerRef.current);
        if (Platform.OS !== "android") {
          draggingRef.current = false;
          flushPendingMetrics();
          return;
        }
        dragSettleTimerRef.current = setTimeout(() => {
          dragSettleTimerRef.current = null;
          draggingRef.current = false;
          flushPendingMetrics();
        }, ANDROID_DRAG_SETTLE_DURATION);
      },
      [flushPendingMetrics, flushScrollIndex],
    );

    /** 操作中は一覧のonScrollを待たず、つまみを指・マウスへ追従させる。 */
    const commitScrollIndex = useCallback(
      (centerIndex: number, updateVisualThumb = true) => {
        const { firstVisibleIndex, lastVisibleIndex, totalCount } = metricsRef.current;
        const maximumIndex = Math.max(0, totalCount - 1);
        const visibleSpan = Math.min(maximumIndex, Math.max(0, lastVisibleIndex - firstVisibleIndex));
        const targetIndex = clamp(centerIndex, 0, maximumIndex);
        const firstIndex = clamp(targetIndex - visibleSpan / 2, 0, maximumIndex - visibleSpan);
        dragTargetIndexRef.current = targetIndex;
        metricsRef.current = {
          ...metricsRef.current,
          centerVisibleIndex: targetIndex,
          firstVisibleIndex: firstIndex,
          lastVisibleIndex: firstIndex + visibleSpan,
        };
        const maximumTravel = Math.max(0, trackHeightRef.current - thumbHeightRef.current);
        const nextThumbTop = maximumIndex > 0 ? (targetIndex / maximumIndex) * maximumTravel : 0;
        thumbTopRef.current = nextThumbTop;
        if (updateVisualThumb) {
          cancelAnimation(thumbTop);
          thumbTop.set(nextThumbTop);
        }
        scheduleScrollIndex(targetIndex);
      },
      [scheduleScrollIndex, thumbTop],
    );

    /** UIスレッドが確定したつまみ位置を、一覧移動用のレスindexへ反映する。 */
    const commitNativeThumbTop = useCallback(
      (nextThumbTop: number) => {
        const maximumIndex = Math.max(0, metricsRef.current.totalCount - 1);
        const maximumTravel = Math.max(1, trackHeightRef.current - thumbHeightRef.current);
        const clampedThumbTop = clamp(nextThumbTop, 0, maximumTravel);
        thumbTopRef.current = clampedThumbTop;
        commitScrollIndex((clampedThumbTop / maximumTravel) * maximumIndex, false);
      },
      [commitScrollIndex],
    );

    /** トラック上の移動量を表示レス配列のindexへ変換する。 */
    const scrollFromDragDistance = useCallback(
      (startThumbTop: number, dragDistance: number) => {
        const maximumIndex = Math.max(0, metricsRef.current.totalCount - 1);
        const maximumTravel = Math.max(1, trackHeightRef.current - thumbHeightRef.current);
        const targetThumbTop = snapThreadScrollbarThumbTop(startThumbTop + dragDistance, maximumTravel);
        commitScrollIndex((targetThumbTop / maximumTravel) * maximumIndex);
      },
      [commitScrollIndex],
    );

    /** 表示幅やドラッグ判定は変えず、つまみ上下の取りこぼしだけを減らす。 */
    const isThumbTouch = useCallback((touchY: number) => {
      const thumbStart = thumbTopRef.current;
      const touchHeight = Math.max(MIN_THUMB_TOUCH_HEIGHT, thumbHeightRef.current);
      return touchY >= thumbStart - THUMB_TOUCH_SLOP && touchY <= thumbStart + touchHeight + THUMB_TOUCH_SLOP;
    }, []);

    /** PanResponderの画面座標を、つまみ位置と同じトラック内座標へ揃える。 */
    const getTrackTouchY = useCallback((event: GestureResponderEvent) => {
      const trackPageY = trackPageYRef.current;
      return trackPageY === null ? event.nativeEvent.locationY : event.nativeEvent.pageY - trackPageY;
    }, []);

    /** トラック上の指定位置をつまみ中央へ合わせ、一覧の移動先として保持する。 */
    const jumpToTrackPosition = useCallback(
      (touchY: number) => {
        const maximumIndex = Math.max(0, metricsRef.current.totalCount - 1);
        const maximumTravel = Math.max(1, trackHeightRef.current - thumbHeightRef.current);
        const targetThumbTop = snapThreadScrollbarThumbTop(touchY - thumbHeightRef.current / 2, maximumTravel);
        const targetIndex = (targetThumbTop / maximumTravel) * maximumIndex;
        dragStartThumbTopRef.current = targetThumbTop;
        commitScrollIndex(targetIndex);
      },
      [commitScrollIndex],
    );

    /** 静止ジャンプの待機タイマーがあれば取り消す。 */
    const cancelStationaryJump = useCallback(() => {
      if (stationaryJumpTimerRef.current === null) return;
      clearTimeout(stationaryJumpTimerRef.current);
      stationaryJumpTimerRef.current = null;
    }, []);

    /** ネイティブ版では、トラック上で短時間静止した場合のジャンプを予約する。 */
    const handleNativeTouchStart = useCallback(
      (event: GestureResponderEvent) => {
        if (Platform.OS === "web" || !thumbPositionResolved) return;
        cancelStationaryJump();
        const { pageX, pageY } = event.nativeEvent;
        const trackY = getTrackTouchY(event);
        const touch: NativeTouchState = {
          startPageX: pageX,
          startPageY: pageY,
          startTrackY: trackY,
          startedOnThumb: isThumbTouch(trackY),
          startedOnNativeThumb:
            Platform.OS === "android" &&
            trackY >= thumbTopRef.current &&
            trackY <= thumbTopRef.current + thumbHeightRef.current,
          horizontalGesture: false,
          dragging: false,
          jumped: false,
        };
        traceThreadLayout("thumb-touch", {
          pageY,
          trackY,
          trackPageY: trackPageYRef.current,
          thumbTop: thumbTopRef.current,
          startedOnThumb: touch.startedOnThumb,
        });
        nativeTouchRef.current = touch;
        if (!trackTapEnabled || touch.startedOnThumb) return;
        stationaryJumpTimerRef.current = setTimeout(() => {
          stationaryJumpTimerRef.current = null;
          if (nativeTouchRef.current !== touch || touch.dragging || touch.horizontalGesture) return;
          touch.jumped = true;
          scrollCallbacksRef.current.onInteractionStart?.();
          cancelMetricsUpdate();
          draggingRef.current = true;
          jumpToTrackPosition(touch.startTrackY);
          finishDrag();
        }, NATIVE_STATIONARY_JUMP_DELAY);
      },
      [
        cancelMetricsUpdate,
        cancelStationaryJump,
        finishDrag,
        getTrackTouchY,
        isThumbTouch,
        jumpToTrackPosition,
        thumbPositionResolved,
        trackTapEnabled,
      ],
    );

    /** 縦方向より先に横へ動いた場合は、トラックタップ候補を取り消す。 */
    const handleNativeTouchMove = useCallback(
      (event: GestureResponderEvent) => {
        const touch = nativeTouchRef.current;
        if (!touch || touch.horizontalGesture) return;
        const horizontalDistance = Math.abs(event.nativeEvent.pageX - touch.startPageX);
        const dragDistance = event.nativeEvent.pageY - touch.startPageY;
        const verticalDistance = Math.abs(dragDistance);
        if (touch.dragging) return;
        if (horizontalDistance > stationaryTouchSlop || verticalDistance > stationaryTouchSlop) {
          cancelStationaryJump();
        }
        if (isHorizontalNavigationGesture(horizontalDistance, verticalDistance)) {
          touch.horizontalGesture = true;
        }
      },
      [cancelStationaryJump, stationaryTouchSlop],
    );

    /** ネイティブのUIスレッド追従を開始し、一覧から届く位置更新を保留する。 */
    const beginNativeThumbDrag = useCallback(
      (startThumbTop: number) => {
        scrolledSinceDispatchRef.current = false;
        traceThreadLayout("thumb-drag-begin", { thumbTop: startThumbTop });
        scrollCallbacksRef.current.onInteractionStart?.();
        cancelStationaryJump();
        cancelMetricsUpdate();
        if (dragSettleTimerRef.current !== null) clearTimeout(dragSettleTimerRef.current);
        dragSettleTimerRef.current = null;
        draggingRef.current = true;
        if (nativeTouchRef.current) nativeTouchRef.current.dragging = true;
        dragStartThumbTopRef.current = startThumbTop;
        dragTargetIndexRef.current = getThreadScrollbarCurrentIndex(metricsRef.current);
      },
      [cancelMetricsUpdate, cancelStationaryJump],
    );

    /** UIスレッド追従の最終位置を一覧へ渡し、既存の終端確定処理へ接続する。 */
    const finishNativeThumbDrag = useCallback(
      (finalThumbTop: number, ownsFinalPosition = false) => {
        traceThreadLayout("thumb-native-finish", { finalThumbTop });
        if (nativeScrollRequestGenerationRef.current !== null || ownedThumbSampleRef.current !== null) {
          pendingScrollIndexRef.current = null;
        }
        ownedThumbSampleRef.current = null;
        nativeScrollRequestGenerationRef.current = null;
        if (ownsFinalPosition) {
          const maximumTravel = Math.max(1, trackHeightRef.current - thumbHeightRef.current);
          const maximumIndex = Math.max(0, metricsRef.current.totalCount - 1);
          const clampedTop = clamp(finalThumbTop, 0, maximumTravel);
          thumbTopRef.current = clampedTop;
          dragTargetIndexRef.current = (clampedTop / maximumTravel) * maximumIndex;
          // 実つまみの離指は最終位置を確定する。途中位置と同じ移動をもう一度要求しない。
          finishDrag(false);
          return;
        }
        commitNativeThumbTop(finalThumbTop);
        finishDrag();
      },
      [commitNativeThumbTop, finishDrag],
    );

    /** 移動を伴わないトラックタップだけを、指を離した時点でジャンプへ確定する。 */
    const handleNativeTouchEnd = useCallback(() => {
      cancelStationaryJump();
      const touch = nativeTouchRef.current;
      nativeTouchRef.current = null;
      if (
        !touch ||
        touch.dragging ||
        touch.jumped ||
        touch.startedOnThumb ||
        touch.horizontalGesture ||
        !trackTapEnabled
      )
        return;
      scrollCallbacksRef.current.onInteractionStart?.();
      cancelMetricsUpdate();
      draggingRef.current = true;
      jumpToTrackPosition(touch.startTrackY);
      finishDrag();
    }, [cancelMetricsUpdate, cancelStationaryJump, finishDrag, jumpToTrackPosition, trackTapEnabled]);

    /** 横ジェスチャーなどでタッチが中断された場合はジャンプ候補を破棄する。 */
    const handleNativeTouchCancel = useCallback(() => {
      cancelStationaryJump();
      nativeTouchRef.current = null;
    }, [cancelStationaryJump]);

    /** ネイティブでは縦移動が優勢になった時だけ、スクロールバーのドラッグを開始する。 */
    const shouldStartPanResponder = useCallback(
      (event: GestureResponderEvent, gestureState: PanResponderGestureState) => {
        if (!thumbPositionResolved) return false;
        const thumbTouch = nativeTouchRef.current?.startedOnThumb ?? isThumbTouch(event.nativeEvent.locationY);
        if (!trackTapEnabled && !thumbTouch) return false;
        if (Platform.OS === "web") return true;
        // 親Responderがつまみを取得するとrequestDisallowInterceptTouchEventでnative Panを中断し、
        // UIの指追従をJSの描画待ちへ戻してしまう。View外の拡張タッチ範囲とトラックは従来経路で扱う。
        if (Platform.OS === "android" && nativeTouchRef.current?.startedOnNativeThumb) return false;
        const horizontalDistance = Math.abs(gestureState.dx);
        const verticalDistance = Math.abs(gestureState.dy);
        if (isHorizontalNavigationGesture(horizontalDistance, verticalDistance)) {
          cancelStationaryJump();
          if (nativeTouchRef.current) nativeTouchRef.current.horizontalGesture = true;
          return false;
        }
        const verticalDrag = isVerticalScrollbarDrag(
          horizontalDistance,
          verticalDistance,
          thumbTouch ? NATIVE_THUMB_DRAG_ACTIVATION_DISTANCE : stationaryTouchSlop + NATIVE_VERTICAL_DRAG_SLOP_MARGIN,
        );
        if (verticalDrag) cancelStationaryJump();
        return verticalDrag;
      },
      [cancelStationaryJump, isThumbTouch, stationaryTouchSlop, thumbPositionResolved, trackTapEnabled],
    );

    /** ネイティブではResponder取得前も含むタッチ開始点からの全移動量を返す。 */
    const getDragDistance = useCallback((event: GestureResponderEvent, gestureState: PanResponderGestureState) => {
      return getThreadScrollbarDragDistance({
        currentPageY: event.nativeEvent.pageY,
        responderDistance: gestureState.dy,
        startPageY: dragStartTouchPageYRef.current,
        useResponderDistance: Platform.OS === "web",
      });
    }, []);

    const panResponder = useMemo(
      () =>
        PanResponder.create({
          onStartShouldSetPanResponder: (event) =>
            Platform.OS === "web" && thumbPositionResolved && (isThumbTouch(getTrackTouchY(event)) || trackTapEnabled),
          onStartShouldSetPanResponderCapture: (event) =>
            Platform.OS === "web" && thumbPositionResolved && (isThumbTouch(getTrackTouchY(event)) || trackTapEnabled),
          onMoveShouldSetPanResponder: shouldStartPanResponder,
          onMoveShouldSetPanResponderCapture: shouldStartPanResponder,
          onPanResponderGrant: (event) => {
            cancelStationaryJump();
            cancelMetricsUpdate();
            if (dragSettleTimerRef.current !== null) clearTimeout(dragSettleTimerRef.current);
            dragSettleTimerRef.current = null;
            draggingRef.current = true;
            cancelAnimation(thumbTop);
            const nativeTouch = nativeTouchRef.current;
            const dragAlreadyStarted = nativeTouch?.dragging ?? false;
            if (nativeTouch) nativeTouch.dragging = true;
            dragStartTouchPageYRef.current = nativeTouch?.startPageY ?? null;
            const touchY = nativeTouch?.startTrackY ?? getTrackTouchY(event);
            const startedOnThumb = nativeTouch?.startedOnThumb ?? isThumbTouch(touchY);
            if (dragAlreadyStarted) return;
            scrollCallbacksRef.current.onInteractionStart?.();
            if (!startedOnThumb) {
              jumpToTrackPosition(touchY);
              return;
            }
            dragStartThumbTopRef.current = thumbTopRef.current;
            dragTargetIndexRef.current = getThreadScrollbarCurrentIndex(metricsRef.current);
          },
          onPanResponderMove: (event, gestureState) => {
            scrollFromDragDistance(dragStartThumbTopRef.current, getDragDistance(event, gestureState));
          },
          onPanResponderRelease: (event, gestureState) => {
            scrollFromDragDistance(dragStartThumbTopRef.current, getDragDistance(event, gestureState));
            finishDrag();
          },
          onPanResponderTerminate: () => {
            cancelStationaryJump();
            nativeTouchRef.current = null;
            finishDrag();
          },
          // 取得済みのドラッグを別Viewへ渡すと途中座標で確定するため、指を離すまで所有権を保持する。
          onPanResponderTerminationRequest: () => false,
          onShouldBlockNativeResponder: () => true,
        }),
      [
        cancelMetricsUpdate,
        cancelStationaryJump,
        finishDrag,
        getDragDistance,
        getTrackTouchY,
        isThumbTouch,
        jumpToTrackPosition,
        scrollFromDragDistance,
        shouldStartPanResponder,
        thumbTop,
        thumbPositionResolved,
        trackTapEnabled,
      ],
    );

    const nativeThumbStyle = useAnimatedStyle(() =>
      supportsOwnedThumb ? {} : { transform: [{ translateY: thumbTop.get() }] },
    );
    const androidThumbProps = useAnimatedProps<NativeThumbProps>(() =>
      supportsOwnedThumb ? { idleTop: thumbTop.get() } : {},
    );

    /** 認識開始・描画の遅れに依存せず、指の画面座標からつまみ位置を確定する。 */
    const resolveNativeThumbTop = useCallback(
      (absoluteY: number) => {
        "worklet";
        return Math.min(
          maximumThumbTravel.get(),
          Math.max(
            0,
            nativeDragStartThumbTop.get() +
              getThreadScrollbarDragDistance({
                currentPageY: absoluteY,
                responderDistance: 0,
                startPageY: nativeDragStartPageY.get(),
                useResponderDistance: false,
              }),
          ),
        );
      },
      [maximumThumbTravel, nativeDragStartPageY, nativeDragStartThumbTop],
    );

    /** 同じ画面フレームに届いた入力から最新の座標だけを表示と一覧の配信側へ渡す。 */
    const publishNativeThumbFrame = useCallback(() => {
      "worklet";
      nativeThumbFrame.set(null);
      if (!nativeDragActive.get()) return;
      const top = pendingNativeThumbTop.get();
      if (thumbTop.get() === top) return;
      nativeThumbTopSample?.setBlocking(top);
      thumbTop.set(top);
    }, [nativeDragActive, nativeThumbFrame, nativeThumbTopSample, pendingNativeThumbTop, thumbTop]);

    /** 離指と再接触では、確定座標を古いフレームで上書きしない。 */
    const cancelNativeThumbFrame = useCallback(() => {
      "worklet";
      const frame = nativeThumbFrame.get();
      if (frame === null) return;
      cancelAnimationFrame(frame);
      nativeThumbFrame.set(null);
    }, [nativeThumbFrame]);

    useEffect(
      () => () => {
        if (COALESCE_NATIVE_THUMB_COMMANDS) scheduleOnUI(cancelNativeThumbFrame);
      },
      [cancelNativeThumbFrame],
    );

    /** 一覧の更新が完了するまで、後続の入力はUI側のつまみ座標へまとめる。 */
    const requestNativeThumbScroll = useCallback(
      (top: number, generation: number) => {
        nativeScrollRequestGenerationRef.current = generation;
        commitNativeThumbTop(top);
      },
      [commitNativeThumbTop],
    );

    useAnimatedReaction(
      () => {
        if (!COALESCE_NATIVE_THUMB_COMMANDS || !nativeDragActive.get()) return null;
        const sampledTop = nativeSampledThumbTop.get();
        if (sampledTop === null) return null;
        const currentTop = thumbTop.get();
        return sampledTop === currentTop ? null : currentTop;
      },
      (top) => {
        if (top === null) return;
        nativeSampledThumbTop.set(null);
        runOnJS(requestNativeThumbScroll)(top, nativeDragGeneration.get());
      },
      [requestNativeThumbScroll],
    );

    /** ツマミ表示はUIスレッドで指へ追従し、一覧移動だけを既存のJSキューへ渡す。 */
    const nativeThumbGesture = useMemo(
      () =>
        Gesture.Pan()
          .enabled(Platform.OS !== "web" && thumbPositionResolved)
          .maxPointers(1)
          .activeOffsetY([-NATIVE_THUMB_DRAG_ACTIVATION_DISTANCE, NATIVE_THUMB_DRAG_ACTIVATION_DISTANCE])
          .failOffsetX([-NATIVE_HORIZONTAL_GESTURE_CANCEL_DISTANCE, NATIVE_HORIZONTAL_GESTURE_CANCEL_DISTANCE])
          .shouldCancelWhenOutside(false)
          .onBegin((event) => {
            cancelNativeThumbFrame();
            nativeDragStartPageY.set(event.absoluteY);
            nativeDragActive.set(false);
            nativeThumbTopSample?.setBlocking(null);
            cancelAnimation(thumbTop);
            nativeDragStartThumbTop.set(thumbTop.get());
          })
          .onStart(() => {
            if (COALESCE_NATIVE_THUMB_COMMANDS) {
              nativeDragGeneration.set(nativeDragGeneration.get() + 1);
              nativeSampledThumbTop.set(nativeDragStartThumbTop.get());
            }
            nativeThumbTopSample?.setBlocking(nativeDragStartThumbTop.get());
            nativeDragActive.set(true);
            runOnJS(beginNativeThumbDrag)(nativeDragStartThumbTop.get());
          })
          .onUpdate((event) => {
            const nextThumbTop = resolveNativeThumbTop(event.absoluteY);
            if (COALESCE_NATIVE_THUMB_COMMANDS) {
              pendingNativeThumbTop.set(nextThumbTop);
              if (nativeThumbFrame.get() === null) {
                nativeThumbFrame.set(requestAnimationFrame(publishNativeThumbFrame));
              }
              return;
            }
            thumbTop.set(nextThumbTop);
            runOnJS(commitNativeThumbTop)(nextThumbTop);
          })
          .onFinalize((event) => {
            if (!nativeDragActive.get()) return;
            cancelNativeThumbFrame();
            nativeDragActive.set(false);
            nativeThumbTopSample?.setBlocking(null);
            const nextThumbTop = resolveNativeThumbTop(event.absoluteY);
            thumbTop.set(nextThumbTop);
            runOnJS(finishNativeThumbDrag)(nextThumbTop);
          }),
      [
        beginNativeThumbDrag,
        cancelNativeThumbFrame,
        commitNativeThumbTop,
        finishNativeThumbDrag,
        resolveNativeThumbTop,
        nativeDragActive,
        nativeDragGeneration,
        nativeDragStartThumbTop,
        nativeDragStartPageY,
        nativeThumbFrame,
        nativeSampledThumbTop,
        nativeThumbTopSample,
        pendingNativeThumbTop,
        publishNativeThumbFrame,
        thumbTop,
        thumbPositionResolved,
      ],
    );

    useEffect(() => {
      if (!trackTapEnabled) cancelStationaryJump();
    }, [cancelStationaryJump, trackTapEnabled]);

    /** キーボード・支援機能から、全体の10%ずつ移動する。 */
    const handleAccessibilityAction = useCallback(
      (event: AccessibilityActionEvent) => {
        if (!thumbPositionResolved) return;
        scrollCallbacksRef.current.onInteractionStart?.();
        cancelMetricsUpdate();
        const direction = event.nativeEvent.actionName === "increment" ? 1 : -1;
        const maximumIndex = Math.max(0, metricsRef.current.totalCount - 1);
        const currentIndex = getThreadScrollbarCurrentIndex(metricsRef.current);
        commitScrollIndex(clamp(currentIndex + maximumIndex * ACCESSIBILITY_SCROLL_STEP * direction, 0, maximumIndex));
        finishDrag();
      },
      [cancelMetricsUpdate, commitScrollIndex, finishDrag, thumbPositionResolved],
    );

    const handleLayout = useCallback(
      (event: LayoutChangeEvent) => {
        const nextWidth = Math.round(event.nativeEvent.layout.width);
        const nextHeight = Math.round(event.nativeEvent.layout.height);
        trackHeightRef.current = nextHeight;
        trackRef.current?.measureInWindow((_x, pageY) => {
          trackPageYRef.current = pageY;
        });
        setTrackSize((current) =>
          current.width === nextWidth && current.height === nextHeight
            ? current
            : { width: nextWidth, height: nextHeight },
        );
        if (!draggingRef.current) updateThumb(false);
      },
      [updateThumb],
    );

    const visibleRange = rangeHeight !== null && <ScrollbarVisibleRange height={rangeHeight} isDark={isDark} />;
    // 短文が続くと可視範囲の帯が大きくなり、自走中に頻繁に動く。帯がつまみの半分以上なら直接描く。
    const cacheThumb = rangeHeight !== null && (!autoScrolling || rangeHeight < MIN_THUMB_VISUAL_HEIGHT / 2);
    const thumbStyle = [
      styles.thumb,
      getScrollbarThumbStyle(isDark, rangeHeight !== null),
      { height: markerThumbHeight },
    ];

    return (
      <View
        ref={trackRef}
        {...panResponder.panHandlers}
        {...WEB_DRAG_PREVENTION_PROPS}
        accessibilityActions={[
          { name: "increment", label: "下へ移動" },
          { name: "decrement", label: "上へ移動" },
        ]}
        accessibilityLabel="勢いグラフ付きレススクロールバー"
        accessibilityRole="adjustable"
        onAccessibilityAction={handleAccessibilityAction}
        onLayout={handleLayout}
        onTouchCancel={handleNativeTouchCancel}
        onTouchEnd={handleNativeTouchEnd}
        onTouchMove={handleNativeTouchMove}
        onTouchStart={handleNativeTouchStart}
        style={[
          styles.track,
          side === "left" ? styles.trackLeft : styles.trackRight,
          isDark && styles.trackDark,
          WEB_TRACK_STYLE,
          { width },
        ]}
      >
        <View
          pointerEvents="none"
          renderToHardwareTextureAndroid={Platform.OS === "android"}
          style={styles.activityGraphOverlay}
        >
          <ThreadActivityGraph
            activityBins={activityBins}
            postMarkers={postMarkers}
            linkMarkers={linkMarkers}
            markerUpdateKey={markerUpdateKey}
            positionKey={positionKey}
            referenceMarkers={referenceMarkers}
            height={trackSize.height}
            side={side}
            thumbHeight={markerThumbHeight}
            trackBackgroundColor={isDark ? TRACK_DARK_BACKGROUND_COLOR : TRACK_BACKGROUND_COLOR}
            width={trackSize.width}
          />
        </View>
        {thumbPositionResolved &&
          (AndroidThreadThumb ? (
            <AndroidThreadThumb
              renderToHardwareTextureAndroid={cacheThumb}
              animatedProps={androidThumbProps}
              onDragStart={(event) => beginNativeThumbDrag(event.nativeEvent.top)}
              onDragMove={({ nativeEvent: { tag, generation, top } }) => {
                ownedThumbSampleRef.current = { tag, generation };
                commitNativeThumbTop(top);
              }}
              onDragEnd={(event) => {
                thumbTop.set(event.nativeEvent.top);
                finishNativeThumbDrag(event.nativeEvent.top, true);
              }}
              style={thumbStyle}
            >
              {visibleRange}
            </AndroidThreadThumb>
          ) : (
            <GestureDetector gesture={nativeThumbGesture}>
              <Reanimated.View style={[thumbStyle, nativeThumbStyle]}>{visibleRange}</Reanimated.View>
            </GestureDetector>
          ))}
      </View>
    );
  },
);

const styles = StyleSheet.create({
  track: {
    position: "relative",
    overflow: "hidden",
    backgroundColor: TRACK_BACKGROUND_COLOR,
  },
  trackLeft: {
    borderRightWidth: StyleSheet.hairlineWidth,
    borderRightColor: "#cbd5e1",
  },
  trackRight: {
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderLeftColor: "#cbd5e1",
  },
  trackDark: { borderColor: "#303846", backgroundColor: TRACK_DARK_BACKGROUND_COLOR },
  activityGraphOverlay: { ...StyleSheet.absoluteFill },
  thumb: {
    position: "absolute",
    right: 1,
    left: 1,
    minHeight: MIN_THUMB_VISUAL_HEIGHT,
  },
});
