/** スクロールバーの勢いとリンク・投稿・安価の位置をSVGへ描画する。 */
import { memo, useMemo } from "react";
import { StyleSheet } from "react-native";
import Svg, { Path } from "react-native-svg";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { LIGHT_MODE_CONTRAST_COLORS } from "@/constants/contrastColors";
import {
  getResponseHighlightPalette,
  type ResponseHighlightColor,
  type ThreadScrollbarSide,
} from "@/functions/settings/interactionSettings";
import {
  ACTIVITY_GRAPH_PADDING,
  createActivityGraphPaths,
  createReferenceOutlinePath,
  groupReferenceGraphPaths,
  mergeOpaqueReferenceBars,
} from "@/functions/thread/activityGraphPaths";
import type { ThreadActivityBin } from "@/functions/thread/threadActivity";
import type { ThreadLinkMarker } from "@/functions/thread/threadLinkMarkers";
import { ThreadScrollbarMarkerPaths } from "./ThreadScrollbarMarkerPath";

const MIN_MARKER_SCROLL_RANGE = 4;
const MARKER_CENTER_INSET = 2;
const REFERENCE_OUTLINE_WIDTH = 0.35;

/** 自分の投稿とその返信を本文側の列に表示する。 */
export type ThreadPostMarker = Omit<ThreadLinkMarker, "kind"> & { kind: "own" | "reply" };

/** 丸と三角を同じ表示順・つまみの可動域で配置する。 */
function useMarkerPoints(
  markers: readonly (ThreadLinkMarker | ThreadPostMarker)[] | undefined,
  height: number,
  markerInset: number,
) {
  return useMemo(
    () =>
      markers?.map(({ kind, position, responseKey }) => ({
        kind,
        position,
        responseKey: `${kind}:${responseKey}`,
        y: getResponseCenterY(position, height, markerInset),
      })) ?? [],
    [height, markers, markerInset],
  );
}

/** 表示レス順を共通座標として、安価の集中位置を示すマーカー。 */
export type ThreadReferenceMarker = {
  responseNumber: number;
  position: number;
  referenceCount: number;
  color: ResponseHighlightColor;
};

/** 数値を指定範囲内へ収める。 */
function clamp(value: number, minimum: number, maximum: number) {
  return Math.min(maximum, Math.max(minimum, value));
}

/** レス比率を各マーカーで共有するY座標へ変換する。 */
function getResponseCenterY(position: number, trackHeight: number, markerInset: number) {
  const inset = clamp(markerInset, 0, trackHeight);
  const y = inset / 2 + clamp(position, 0, 1) * (trackHeight - inset);
  return Math.round(y * 100) / 100;
}

const DARK_ACTIVITY_STYLES = {
  low: { color: "#b5a96d", opacity: 0.56, width: 1.2 },
  medium: { color: "#ead58a", opacity: 0.8, width: 1.45 },
  high: { color: "#e7b184", opacity: 0.9, width: 1.75 },
  veryHigh: { color: "#e7a1a8", opacity: 0.96, width: 2 },
};
const LIGHT_ACTIVITY_STYLES = {
  low: { ...LIGHT_MODE_CONTRAST_COLORS.activityGraph.low, width: 1.2 },
  medium: { ...LIGHT_MODE_CONTRAST_COLORS.activityGraph.medium, width: 1.45 },
  high: { ...LIGHT_MODE_CONTRAST_COLORS.activityGraph.high, width: 1.75 },
  veryHigh: { ...LIGHT_MODE_CONTRAST_COLORS.activityGraph.veryHigh, width: 2 },
};

/** レス位置を縦軸とし、勢いの折れ線と安価・リンクのマーカーを描く。 */
export const ThreadActivityGraph = memo(function ThreadActivityGraph({
  activityBins,
  postMarkers,
  linkMarkers,
  markerUpdateKey,
  positionKey,
  referenceMarkers,
  trackBackgroundColor,
  height,
  width,
  side,
  thumbHeight,
}: {
  activityBins: readonly ThreadActivityBin[];
  postMarkers?: readonly ThreadPostMarker[];
  linkMarkers?: readonly ThreadLinkMarker[];
  markerUpdateKey?: object;
  positionKey: string;
  referenceMarkers: readonly ThreadReferenceMarker[];
  trackBackgroundColor: string;
  height: number;
  width: number;
  side: ThreadScrollbarSide;
  thumbHeight: number;
}) {
  const { customColorsEnabled, isDark, palette } = useAppTheme();
  const customLinkColor = customColorsEnabled ? palette.link : undefined;
  const linePaths = useMemo(
    () =>
      createActivityGraphPaths(
        activityBins,
        width,
        height,
        side,
        isDark ? DARK_ACTIVITY_STYLES : LIGHT_ACTIVITY_STYLES,
      ),
    [activityBins, height, isDark, side, width],
  );

  const markerStartX = side === "left" ? ACTIVITY_GRAPH_PADDING : width - ACTIVITY_GRAPH_PADDING;
  const markerDirection = side === "left" ? 1 : -1;
  // 本文が収まってつまみが動かない場合は、各マーカーをトラック全体に配置する。
  const markerInset = height - thumbHeight < MIN_MARKER_SCROLL_RANGE ? 2 * ACTIVITY_GRAPH_PADDING : thumbHeight;

  const hasActivity = linePaths.length > 0;
  const { referencePaths, referenceOutline } = useMemo(() => {
    if (!referenceMarkers.length || height <= 0 || width <= 0) return { referencePaths: [], referenceOutline: "" };
    const colors: Partial<Record<ResponseHighlightColor, string>> = {};
    const segments = referenceMarkers.map(({ color, position, referenceCount, responseNumber }) => {
      colors[color] ??= getResponseHighlightPalette(color, isDark ? "dark" : "light").accentColor;
      const emphasis = referenceCount >= 7 ? 1 : clamp(Math.log2(referenceCount + 1) / 3, 0.3, 1);
      const length = (width - ACTIVITY_GRAPH_PADDING * 2) * (0.22 + emphasis * 0.55);
      return {
        x1: markerStartX,
        x2: markerStartX + markerDirection * length,
        y: getResponseCenterY(position, height, markerInset),
        responseNumber,
        color: colors[color],
        opacity: 0.72 + emphasis * 0.28,
        width: 1.4 + emphasis * 1.2,
      };
    });
    const bars = mergeOpaqueReferenceBars(segments);
    return {
      referencePaths: groupReferenceGraphPaths(bars),
      referenceOutline: hasActivity ? createReferenceOutlinePath(bars, REFERENCE_OUTLINE_WIDTH) : "",
    };
  }, [hasActivity, height, isDark, markerDirection, markerInset, markerStartX, referenceMarkers, width]);

  // リンク分類の途中通知や自分の投稿の反映では、勢いと安価のSVG要素を作り直さない。
  const graph = useMemo(
    () => (
      <Svg pointerEvents="none" width={width} height={height} style={styles.activityGraph}>
        {linePaths.map((line) => (
          <Path
            key={line.key}
            d={line.d}
            fill="none"
            opacity={line.opacity}
            stroke={line.color}
            strokeWidth={line.width}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}
        {referenceOutline ? <Path d={referenceOutline} fill={trackBackgroundColor} opacity={0.85} /> : null}
        {referencePaths.map(({ responseNumber, d, opacity, color, width }) => (
          <Path
            key={`reference-marker-${responseNumber}`}
            d={d}
            fill="none"
            opacity={opacity}
            stroke={color}
            strokeWidth={width}
            strokeLinecap="butt"
          />
        ))}
      </Svg>
    ),
    [height, linePaths, referenceOutline, referencePaths, trackBackgroundColor, width],
  );

  const linkPoints = useMarkerPoints(linkMarkers, height, markerInset);
  const postPoints = useMarkerPoints(postMarkers, height, markerInset);
  const linkX = markerStartX + markerDirection * MARKER_CENTER_INSET;

  if (
    width <= 0 ||
    height <= 0 ||
    (!linePaths.length && !referencePaths.length && !linkPoints.length && !postPoints.length)
  )
    return null;

  return (
    <>
      {graph}
      {linkPoints.length > 0 ? (
        <ThreadScrollbarMarkerPaths
          key={positionKey}
          customLinkColor={customLinkColor}
          height={height}
          isDark={isDark}
          outlineColor={trackBackgroundColor}
          points={linkPoints}
          updateKey={markerUpdateKey}
          width={width}
          x={linkX}
        />
      ) : null}
      {postPoints.length > 0 ? (
        <ThreadScrollbarMarkerPaths
          key={`posts:${positionKey}`}
          height={height}
          isDark={isDark}
          outlineColor={trackBackgroundColor}
          points={postPoints}
          updateKey={markerUpdateKey}
          width={width}
          x={width - linkX}
          shape={side}
        />
      ) : null}
    </>
  );
});

const styles = StyleSheet.create({
  activityGraph: { ...StyleSheet.absoluteFill, pointerEvents: "none" },
});
