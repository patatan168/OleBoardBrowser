/** Androidの仮表示を1つのnative描画面へ集約し、非対応ランタイムでは従来描画を使う。 */
import { requireNativeView, requireOptionalNativeModule } from "expo";
import { memo, type RefObject, useEffect, useMemo, useState } from "react";
import {
  findNodeHandle,
  Platform,
  processColor,
  type ScrollView,
  StyleSheet,
  type View,
  type ViewProps,
} from "react-native";
import type { SharedValue } from "react-native-reanimated";
import { useAppTheme, useAppThemeSurfaceSettings } from "@/components/theme/AppThemeProvider";
import { LINK_COLORS } from "@/constants/theme";
import { withColorOpacity } from "@/functions/settings/themeSettings";
import type { ScrollPlaceholderCoverage } from "@/functions/thread/scrollPlaceholderGeometry";
import type { NativeTextPreview } from "./nativeTextPreview";
import { ThreadScrollPlaceholder } from "./ThreadScrollPlaceholder";

type Props = {
  coverage: ScrollPlaceholderCoverage;
  correctionSequence?: number;
  rebaseCorrection?: boolean;
  correctionOffset?: number;
  correctionRelative?: boolean;
  correctionStopsMomentum?: boolean;
  stopMomentumSequence?: number;
  mountedCellContainerRef?: RefObject<React.ComponentRef<typeof View> | null>;
  useMountedCellCoverage?: boolean;
  textPreview?: NativeTextPreview;
  textContinuityEnabled?: boolean;
  responseSkeletonBorder?: boolean;
  diagnosticsEnabled?: boolean;
  previewModelKey?: number;
  previewGeometry?: string;
  nativeOffset: SharedValue<number>;
  viewportHeight: number;
  scrollViewRef: RefObject<React.ComponentRef<typeof ScrollView> | null>;
};
type NativeProps = ViewProps & {
  coverage: number[];
  scrollCorrection?: number[];
  stopMomentumSequence?: number;
  previewData?: string;
  previewGeometry?: string;
  textContinuityEnabled?: boolean;
  diagnosticsEnabled?: boolean;
  gapColor: number;
  lineColor: number;
  skeletonBorderColor: number;
  scrollViewTag: number | null;
  mountedCellContainerTag?: number | null;
  verifyMountedCellCoverage?: boolean;
  clipResponseSurfaces?: boolean;
};
const nativeModule =
  Platform.OS === "android"
    ? requireOptionalNativeModule<{
        driveAutoScroll?: (tag: number, speed: number, end: number) => void;
        supportsTextPreview?: boolean;
        supportsPreviewAnchors?: boolean;
        supportsScrollCorrection?: boolean;
        supportsMomentumScrollCorrection?: boolean;
        supportsMomentumStop?: boolean;
        supportsCoverageDiagnostics?: boolean;
        supportsMountedCellCoverage?: boolean;
        supportsResponseMountedCellCoverage?: boolean;
        supportsResponseSurfaceOcclusion?: boolean;
      }>("AndroidScrollPlaceholder")
    : null;
/** 旧APKでは自走をJS側で処理する。 */
export const driveNativeAutoScroll = nativeModule?.driveAutoScroll;
/** Canvas本文に未対応のAPKでは事前計測も行わない。 */
export const supportsNativeTextPreview = nativeModule?.supportsTextPreview === true;
/** アンカーの色を描けるAPKでだけ対象を広げる。 */
export const supportsNativePreviewAnchors = nativeModule?.supportsPreviewAnchors === true;
/** セルのFabric配置と同じ描画フレームで原点を変更できるAPKだけを使う。 */
export const supportsNativeScrollCorrection = nativeModule?.supportsScrollCorrection === true;
/** 慣性を保って描画直前の実位置へ差分補正できるAPKだけを使う。 */
export const supportsNativeMomentumScrollCorrection = nativeModule?.supportsMomentumScrollCorrection === true;
/** バー開始時と明示移動先で、旧フリックの慣性だけを終了できるAPKか判定する。 */
export const supportsNativeMomentumStop = nativeModule?.supportsMomentumStop === true;
/** 実配置されたホーム行の範囲を描画時に確認し、JS通知との1フレームのずれを避けられるか。 */
export const supportsNativeMountedCellCoverage = nativeModule?.supportsMountedCellCoverage === true;
/** 日時などが空のレスでも、移動先の実配置をAndroid側で確認できるAPKか判定する。 */
export const supportsNativeResponseMountedCellCoverage = nativeModule?.supportsResponseMountedCellCoverage === true;
/** 共有背景のレスが占める範囲を、ネイティブの仮表示から除外できるか判定する。 */
export const supportsNativeResponseSurfaceOcclusion = nativeModule?.supportsResponseSurfaceOcclusion === true;
const NativeView = nativeModule ? requireNativeView<NativeProps>("AndroidScrollPlaceholder") : null;
/** 共有スクロール位置は、AndroidのJavaScript描画へフォールバックするときだけ購読する。 */
export const requiresAnimatedScrollPlaceholderOffset = Platform.OS === "android" && NativeView === null;

/** 古いバイナリやAndroid以外でも、同じ仮表示の契約を維持する。 */
export const NativeThreadScrollPlaceholder = memo(function NativeThreadScrollPlaceholder(props: Props) {
  return NativeView ? <NativePlaceholder {...props} /> : <ThreadScrollPlaceholder {...props} />;
});

/** 対象ScrollViewだけを結び付け、スクロールごとの属性転送をなくす。 */
function NativePlaceholder({
  coverage,
  scrollViewRef,
  textPreview,
  textContinuityEnabled = false,
  responseSkeletonBorder = false,
  diagnosticsEnabled = false,
  previewModelKey,
  previewGeometry,
  correctionSequence = 0,
  rebaseCorrection = false,
  correctionOffset = 0,
  correctionRelative = false,
  correctionStopsMomentum = false,
  stopMomentumSequence = 0,
  mountedCellContainerRef,
  useMountedCellCoverage = true,
}: Props) {
  const { backgroundImageVisible, customColorsEnabled, isDark, palette } = useAppTheme();
  const { responseSurfaceOpacity } = useAppThemeSurfaceSettings();
  const [scrollViewTag, setScrollViewTag] = useState<number | null>(null);
  const [mountedCellContainerTag, setMountedCellContainerTag] = useState<number | null>(null);
  // 先に描画する仮表示より後でScrollViewのrefが付くため、全refの接続後に解決する。
  useEffect(() => {
    setScrollViewTag(findNodeHandle(scrollViewRef.current) ?? null);
    setMountedCellContainerTag(
      supportsNativeMountedCellCoverage && mountedCellContainerRef
        ? (findNodeHandle(mountedCellContainerRef.current) ?? null)
        : null,
    );
  }, [mountedCellContainerRef, scrollViewRef]);
  const gapColor = processColor(
    backgroundImageVisible ? withColorOpacity(palette.surface, responseSurfaceOpacity) : palette.surface,
  );
  const lineColor = processColor(palette.secondaryText);
  const skeletonBorderColor = processColor(responseSkeletonBorder ? (isDark ? "#374151" : "#e5e7eb") : "transparent");
  const previewData = useMemo(() => {
    if (!supportsNativeTextPreview || !textPreview || backgroundImageVisible || customColorsEnabled) return "";
    return JSON.stringify({
      ...textPreview,
      key: previewModelKey,
      bodyLinkColor: isDark ? LINK_COLORS.dark : LINK_COLORS.light,
      colors: isDark
        ? ["#151a23", "#374151", "#e2e8f0", "#a8b3c4", "#93c5fd", "#303846", "#e2e8f0"]
        : ["#ffffff", "#e5e7eb", "#334155", "#64748b", "#2563eb", "#cbd5e1", "#1e293b"],
      homeColors: isDark
        ? [
            "#151a23",
            "#202631",
            "#cbd5e1",
            "#f1f5f9",
            "#a8b3c4",
            "#303846",
            "#172554",
            "#bfdbfe",
            "#102a20",
            "#4ade80",
            "#60a5fa",
            "#d7a177",
            "#94a3b8",
            "#f59e0b",
          ]
        : [
            "#ffffff",
            "#e2e8f0",
            "#475569",
            "#0f172a",
            "#64748b",
            "#cbd5e1",
            "#eff6ff",
            "#1e3a8a",
            "#f0fdf4",
            "#16a34a",
            "#60a5fa",
            "#c2410c",
            "#94a3b8",
            "#f59e0b",
          ],
    });
  }, [textPreview, previewModelKey, backgroundImageVisible, customColorsEnabled, isDark]);
  const nativeCoverage = useMemo(
    () => [coverage.contentEnd, ...coverage.ranges.flatMap(({ start, end }) => [start, end])],
    [coverage],
  );
  const nativeScrollCorrection = useMemo(
    () => [
      correctionSequence,
      rebaseCorrection ? (correctionRelative ? 2 : correctionStopsMomentum && supportsNativeMomentumStop ? 4 : 1) : 0,
      correctionOffset,
    ],
    [correctionSequence, rebaseCorrection, correctionRelative, correctionStopsMomentum, correctionOffset],
  );
  const clipResponseSurfaces =
    supportsNativeResponseSurfaceOcclusion &&
    responseSkeletonBorder &&
    !isDark &&
    !customColorsEnabled &&
    !backgroundImageVisible;
  if (!NativeView) return null;
  return (
    <NativeView
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={StyleSheet.absoluteFill}
      coverage={nativeCoverage}
      gapColor={typeof gapColor === "number" ? gapColor : 0}
      lineColor={typeof lineColor === "number" ? lineColor : 0}
      skeletonBorderColor={typeof skeletonBorderColor === "number" ? skeletonBorderColor : 0}
      scrollViewTag={scrollViewTag}
      {...(supportsNativeMountedCellCoverage
        ? { mountedCellContainerTag: useMountedCellCoverage || clipResponseSurfaces ? mountedCellContainerTag : null }
        : {})}
      {...(supportsNativeResponseSurfaceOcclusion
        ? { verifyMountedCellCoverage: useMountedCellCoverage, clipResponseSurfaces }
        : {})}
      {...(nativeModule?.supportsCoverageDiagnostics ? { diagnosticsEnabled } : {})}
      {...(supportsNativeMomentumStop ? { stopMomentumSequence } : {})}
      {...(supportsNativeScrollCorrection
        ? {
            scrollCorrection: nativeScrollCorrection,
          }
        : {})}
      {...(supportsNativeTextPreview
        ? {
            previewData,
            previewGeometry: previewData ? (previewGeometry ?? "") : "",
            textContinuityEnabled: previewData ? textContinuityEnabled : false,
          }
        : {})}
    />
  );
}
