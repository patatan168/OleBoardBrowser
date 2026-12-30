/** 再表示セルの高さ保持・ピクセル配置・位置アニメーションと診断計測を管理する。 */
import { type ReactElement, type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { type LayoutChangeEvent, PixelRatio, Platform, StyleSheet, View } from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { isThreadLayoutTraceEnabled, traceThreadLayout } from "@/functions/thread/threadLayoutTrace";
import { getRemountLayoutMinimumHeight } from "@/functions/thread/virtualizedRenderRange";
import { supportsNativeScrollCorrection } from "./NativeThreadScrollPlaceholder";
import { useCurrentLayoutHandler } from "./useCurrentLayoutHandler";

/** セルの高さ保持と一覧の初回表示待機で共有する解除時間。 */
export const REMOUNT_LAYOUT_STABILIZATION_MS = 120;
const ITEM_POSITION_TRANSITION_DURATION_MS = 83.3;

/** React内部の参照を持たずに再通知できる、セルの数値レイアウト計測値。 */
type CellLayout = LayoutChangeEvent["nativeEvent"]["layout"];
export type ItemLayoutMeasurement = { nativeEvent: { layout: Pick<CellLayout, "height"> & Partial<CellLayout> } };

type StabilizedItemContainerProps = {
  auditModelId: number;
  expectedHeight: number;
  /** スレッド一覧の先頭では、タイトルの実測通知を待たずに行を隙間なく積む。 */
  naturalFlow?: boolean;
  animatePosition: boolean;
  children: ReactElement | null;
  correctionDebt: number;
  itemKey: string;
  /** レスの表示条件が変わった場合に、前の自然高を再通知しないためのキー。 */
  layoutCacheKey?: string;
  minimumMountHeight: number | undefined;
  onLayout: (event: ItemLayoutMeasurement) => void;
  /** 本文の実測高と、commit済み外寸が一致した時だけ配置完了を通知する。 */
  onPlacementLayout?: () => void;
  stableMountHeight: number | undefined;
  top: number;
};

type AnimatedPositionedItemContainerProps = Pick<
  StabilizedItemContainerProps,
  "animatePosition" | "children" | "onLayout" | "top"
> & {
  containerTop: number;
  containerRef: RefObject<React.ComponentRef<typeof View> | null>;
  placementOffset: number;
  stabilizationStyle: false | { height: number; overflow: "hidden" } | { minHeight: number };
};

/** native直接配置を使えない環境だけで、位置補間用のworkletとshared valueを保持する。 */
function AnimatedPositionedItemContainer({
  animatePosition,
  children,
  containerTop,
  containerRef,
  onLayout,
  placementOffset,
  stabilizationStyle,
  top,
}: AnimatedPositionedItemContainerProps) {
  const visualTop = useSharedValue(top);
  const positionTarget = useSharedValue(top);
  const positionAnimationEnabledRef = useRef(animatePosition);
  const positionEffectInitializedRef = useRef(false);
  const shouldAnimatePosition = animatePosition && positionAnimationEnabledRef.current;
  const isAndroid = Platform.OS === "android";
  const handleLayout = useCurrentLayoutHandler(onLayout, containerRef);
  const animatedPositionStyle = useAnimatedStyle(() => {
    if (isAndroid) {
      return {
        transform: [
          {
            translateY: shouldAnimatePosition
              ? withTiming(placementOffset, {
                  duration: ITEM_POSITION_TRANSITION_DURATION_MS,
                  easing: Easing.out(Easing.quad),
                  reduceMotion: ReduceMotion.System,
                })
              : placementOffset,
          },
        ],
      };
    }
    return {
      transform: [
        { translateY: placementOffset + (shouldAnimatePosition ? visualTop.value - positionTarget.value : 0) },
      ],
    };
  });

  useLayoutEffect(() => {
    if (isAndroid) {
      positionAnimationEnabledRef.current = animatePosition;
      return;
    }
    // 初期値はuseSharedValueへ設定済み。再マウントごとの同値送信を避ける。
    if (!positionEffectInitializedRef.current) {
      positionEffectInitializedRef.current = true;
      return;
    }
    if (!animatePosition) {
      // スクロール中はReact側の配置を使い、アニメーションを無効にする時だけ補間を解除する。
      if (positionAnimationEnabledRef.current) visualTop.value = top;
      positionAnimationEnabledRef.current = false;
      return;
    }
    if (!positionAnimationEnabledRef.current) {
      positionTarget.value = top;
      visualTop.value = top;
      positionAnimationEnabledRef.current = true;
      return;
    }
    positionTarget.value = top;
    cancelAnimation(visualTop);
    visualTop.value = withTiming(top, {
      duration: ITEM_POSITION_TRANSITION_DURATION_MS,
      easing: Easing.out(Easing.quad),
      reduceMotion: ReduceMotion.System,
    });
  }, [animatePosition, isAndroid, positionTarget, top, visualTop]);

  return (
    <Animated.View
      ref={containerRef}
      onLayout={handleLayout}
      style={[styles.item, { top: containerTop }, animatedPositionStyle, stabilizationStyle]}
    >
      {children}
    </Animated.View>
  );
}

/** 診断有効時だけ、配置に使った値とは独立してネイティブの高さを確認する。 */
function useCellLayoutAudit(
  containerRef: RefObject<React.ComponentRef<typeof View> | null>,
  {
    auditModelId,
    correctionDebt,
    expectedHeight,
    itemKey,
    top,
  }: Pick<StabilizedItemContainerProps, "auditModelId" | "correctionDebt" | "expectedHeight" | "itemKey" | "top">,
  stabilizationActive: boolean,
) {
  // 診断時だけ、固定高の解除と位置アニメーション後にネイティブの高さを独立して再取得する。
  // 表示を変えずに照合し、別条件への切り替え・アンマウント後の応答は捨てる。
  useLayoutEffect(() => {
    if (!isThreadLayoutTraceEnabled() || stabilizationActive) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      containerRef.current?.measure((_x, _y, width, height, _pageX, pageY) => {
        if (cancelled || width <= 0 || !isThreadLayoutTraceEnabled()) return;
        traceThreadLayout("height-audit", {
          modelId: auditModelId,
          itemKey,
          modelHeight: expectedHeight,
          nativeHeight: height,
          modelTop: top - correctionDebt,
          nativePageY: pageY,
        });
      });
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [auditModelId, containerRef, correctionDebt, expectedHeight, itemKey, stabilizationActive, top]);
}

/** 診断を有効にした場合だけ、実配置から独立した計測をレスへ取り付ける。 */
function FabricCellLayoutAudit({
  containerRef,
  placement,
}: {
  containerRef: RefObject<React.ComponentRef<typeof View> | null>;
  placement: StabilizedItemContainerProps;
}) {
  useCellLayoutAudit(containerRef, placement, false);
  return null;
}

/** Androidの固定外寸と自然高を照合し、位置と外寸を同じFabric commitへ渡す。 */
function FabricPositionedItemContainer(props: StabilizedItemContainerProps) {
  const { auditModelId, children, correctionDebt, expectedHeight, layoutCacheKey, onLayout, onPlacementLayout, top } =
    props;
  const containerRef = useRef<React.ComponentRef<typeof View>>(null);
  // 大きな絶対座標でYogaの丸め誤差が出ないよう、原点で測って描画位置だけを移す。
  const placementOffset = PixelRatio.roundToNearestPixel(top - correctionDebt);

  const naturalLayoutRef = useRef<{
    layoutCacheKey?: string;
    measurement: ItemLayoutMeasurement;
    modelId: number;
    notified: StabilizedItemContainerProps["onLayout"];
  } | null>(null);
  const placementHeightRef = useRef<number | null>(null);
  const notifiedPlacementRef = useRef<(() => void) | undefined>(undefined);
  /** 同じモデルには実測と外寸が揃った最初の配置通知だけを送る。 */
  const reportPlacement = useCallback(() => {
    if (!onPlacementLayout || notifiedPlacementRef.current === onPlacementLayout) return;
    const natural = naturalLayoutRef.current?.measurement.nativeEvent.layout.height;
    const placed = placementHeightRef.current;
    if (natural === undefined || placed === null) return;
    const placedHeight = PixelRatio.roundToNearestPixel(placed);
    if (
      PixelRatio.roundToNearestPixel(natural) !== placedHeight ||
      PixelRatio.roundToNearestPixel(expectedHeight) !== placedHeight
    )
      return;
    notifiedPlacementRef.current = onPlacementLayout;
    onPlacementLayout();
  }, [expectedHeight, onPlacementLayout]);
  /** 本文の自然高だけを測り、外寸の変更は一覧モデルと同じcommitへ送る。 */
  const handleNaturalLayout = useCallback(
    (event: LayoutChangeEvent) => {
      // SyntheticEventを残すと_targetInst経由で古いFiberツリーまで保持するため、数値だけ複製する。
      const { x, y, width, height } = event.nativeEvent.layout;
      const measurement = { nativeEvent: { layout: { x, y, width, height } } };
      naturalLayoutRef.current = { layoutCacheKey, measurement, modelId: auditModelId, notified: onLayout };
      onLayout(measurement);
      reportPlacement();
    },
    [auditModelId, layoutCacheKey, onLayout, reportPlacement],
  );
  /** 外寸が新しい本文高へ追いついた後に、次のスクロール先を公開する。 */
  const handlePlacementLayout = useCallback(
    (event: LayoutChangeEvent) => {
      placementHeightRef.current = event.nativeEvent.layout.height;
      reportPlacement();
    },
    [reportPlacement],
  );
  useLayoutEffect(() => {
    if (!naturalLayoutRef.current) return;
    let cancelled = false;
    queueMicrotask(() => {
      // 親のモデル確定後、同じ表示条件で計測した自然高だけを引き継ぐ。
      const observed = naturalLayoutRef.current;
      if (cancelled || !observed) return;
      if (
        observed.layoutCacheKey === layoutCacheKey &&
        (observed.modelId !== auditModelId || observed.notified !== onLayout)
      ) {
        observed.modelId = auditModelId;
        observed.notified = onLayout;
        onLayout(observed.measurement);
      }
      // 外寸が実測値へ追いつくだけなら、同じ自然高の再送は不要。
      reportPlacement();
    });
    return () => {
      cancelled = true;
    };
  }, [auditModelId, layoutCacheKey, onLayout, reportPlacement]);

  return (
    <View
      ref={containerRef}
      onLayout={handlePlacementLayout}
      style={
        props.naturalFlow
          ? styles.flowItem
          : [
              styles.item,
              { top: 0, height: expectedHeight, overflow: "hidden", transform: [{ translateY: placementOffset }] },
            ]
      }
    >
      <View onLayout={handleNaturalLayout}>{children}</View>
      {isThreadLayoutTraceEnabled() ? <FabricCellLayoutAudit containerRef={containerRef} placement={props} /> : null}
    </View>
  );
}

/** 旧環境の再表示セルでは、短時間の高さ保持と位置補間を行う。 */
function LegacyStabilizedItemContainer(props: StabilizedItemContainerProps) {
  const {
    animatePosition,
    children,
    correctionDebt,
    itemKey,
    minimumMountHeight,
    onLayout,
    onPlacementLayout,
    stableMountHeight,
    top,
  } = props;
  const containerRef = useRef<React.ComponentRef<typeof View>>(null);
  const [mountStabilization] = useState(() => {
    const enabled = Platform.OS === "android";
    return {
      fixedHeight: getRemountLayoutMinimumHeight(stableMountHeight, enabled),
      minimumHeight: getRemountLayoutMinimumHeight(minimumMountHeight, enabled),
    };
  });
  const [stabilizationActive, setStabilizationActive] = useState(() => mountStabilization.minimumHeight !== undefined);
  /** 旧環境は自然レイアウトと配置完了を従来と同じ通知で扱う。 */
  const handleLegacyLayout = useCallback(
    (event: ItemLayoutMeasurement) => {
      onLayout(event);
      onPlacementLayout?.();
    },
    [onLayout, onPlacementLayout],
  );
  const containerTop = Platform.OS === "android" ? 0 : top - correctionDebt;
  const placementOffset = Platform.OS === "android" ? PixelRatio.roundToNearestPixel(top - correctionDebt) : 0;

  useEffect(() => {
    if (!stabilizationActive) return;
    traceThreadLayout("remount-floor-start", {
      itemKey,
      minimumMountHeight: mountStabilization.minimumHeight ?? 0,
    });
    const timer = setTimeout(() => {
      traceThreadLayout("remount-floor-release", {
        itemKey,
        minimumMountHeight: mountStabilization.minimumHeight ?? 0,
      });
      setStabilizationActive(false);
    }, REMOUNT_LAYOUT_STABILIZATION_MS);
    return () => clearTimeout(timer);
  }, [itemKey, mountStabilization.minimumHeight, stabilizationActive]);

  useCellLayoutAudit(containerRef, props, stabilizationActive);
  const stabilizationStyle: AnimatedPositionedItemContainerProps["stabilizationStyle"] =
    stabilizationActive && mountStabilization.minimumHeight !== undefined
      ? mountStabilization.fixedHeight !== undefined
        ? { height: mountStabilization.fixedHeight, overflow: "hidden" }
        : { minHeight: mountStabilization.minimumHeight }
      : false;
  return (
    <AnimatedPositionedItemContainer
      animatePosition={animatePosition}
      containerTop={containerTop}
      containerRef={containerRef}
      onLayout={onPlacementLayout ? handleLegacyLayout : onLayout}
      placementOffset={placementOffset}
      stabilizationStyle={stabilizationStyle}
      top={top}
    >
      {children}
    </AnimatedPositionedItemContainer>
  );
}

/** ランタイムの対応状況に合わせて、再表示セルの配置実装を選ぶ。 */
export const StabilizedItemContainer =
  Platform.OS === "android" && supportsNativeScrollCorrection
    ? FabricPositionedItemContainer
    : LegacyStabilizedItemContainer;

const styles = StyleSheet.create({
  item: { position: "absolute", right: 0, left: 0 },
  flowItem: { flexShrink: 0 },
});
