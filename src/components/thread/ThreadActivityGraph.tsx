/** スクロールバーの勢いとリンク・安価の位置をSVGへ描画する。 */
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
import { groupActivityGraphPaths, groupReferenceGraphPaths } from "@/functions/thread/activityGraphPaths";
import type { ThreadActivityBin } from "@/functions/thread/threadActivity";
import type { ThreadLinkMarker } from "@/functions/thread/threadLinkMarkers";
import { ThreadLinkMarkerPaths } from "./ThreadLinkMarkerPath";

const ACTIVITY_GRAPH_PADDING = 4;
const ACTIVITY_MEDIUM_INTENSITY = 0.46;
const MIN_MARKER_SCROLL_RANGE = 4;
const LINK_MARKER_CENTER_INSET = 2;

/** 表示レス順を共通座標として、安価の集中位置を示すマーカー。 */
export type ThreadReferenceMarker = {
  responseNumber: number;
  position: number;
  referenceCount: number;
  color: ResponseHighlightColor;
};

type ActivityGraphPoint = {
  intensity: number;
  x: number;
  y: number;
};

/** 数値を指定範囲内へ収める。 */
function clamp(value: number, minimum: number, maximum: number) {
  return Math.min(maximum, Math.max(minimum, value));
}

/** レス比率を安価バーとリンクの丸で共有するY座標へ変換する。 */
function getResponseCenterY(position: number, trackHeight: number, markerInset: number) {
  const inset = clamp(markerInset, 0, trackHeight);
  const y = inset / 2 + clamp(position, 0, 1) * (trackHeight - inset);
  return Math.round(y * 100) / 100;
}

/** 勢いが強い区間ほど暖色かつ太い線にし、狭いスクロールバーでも変化を読み取れるようにする。 */
function getActivityLineStyle(intensity: number, dark: boolean) {
  if (dark) {
    if (intensity >= 0.82) return { color: "#e7a1a8", opacity: 0.96, width: 2 };
    if (intensity >= 0.62) return { color: "#e7b184", opacity: 0.9, width: 1.75 };
    if (intensity >= ACTIVITY_MEDIUM_INTENSITY) return { color: "#ead58a", opacity: 0.8, width: 1.45 };
    return { color: "#b5a96d", opacity: 0.56, width: 1.2 };
  }
  if (intensity >= 0.82) return { ...LIGHT_MODE_CONTRAST_COLORS.activityGraph.veryHigh, width: 2 };
  if (intensity >= 0.62) return { ...LIGHT_MODE_CONTRAST_COLORS.activityGraph.high, width: 1.75 };
  if (intensity >= ACTIVITY_MEDIUM_INTENSITY) {
    return { ...LIGHT_MODE_CONTRAST_COLORS.activityGraph.medium, width: 1.45 };
  }
  return { ...LIGHT_MODE_CONTRAST_COLORS.activityGraph.low, width: 1.2 };
}

/** レス位置を縦軸とし、勢いの折れ線と安価・リンクのマーカーを描く。 */
export const ThreadActivityGraph = memo(function ThreadActivityGraph({
  activityBins,
  linkMarkers,
  linkMarkerUpdateKey,
  positionKey,
  referenceMarkers,
  trackBackgroundColor,
  height,
  width,
  side,
  thumbHeight,
}: {
  activityBins: readonly ThreadActivityBin[];
  linkMarkers?: readonly ThreadLinkMarker[];
  linkMarkerUpdateKey?: object;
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
  const points = useMemo<ActivityGraphPoint[]>(() => {
    if (activityBins.length === 0 || height <= 0 || width <= 0) return [];
    const graphWidth = Math.max(1, width - ACTIVITY_GRAPH_PADDING * 2);
    const graphHeight = Math.max(1, height - ACTIVITY_GRAPH_PADDING * 2);
    return activityBins.map((bin, index, bins) => ({
      intensity: bin.intensity,
      x: ACTIVITY_GRAPH_PADDING + (side === "left" ? bin.intensity : 1 - bin.intensity) * graphWidth,
      y: bins.length === 1 ? height / 2 : ACTIVITY_GRAPH_PADDING + (index / Math.max(1, bins.length - 1)) * graphHeight,
    }));
  }, [activityBins, height, side, width]);

  const linePaths = useMemo(
    () =>
      groupActivityGraphPaths(
        points.slice(1).map((point, index) => {
          const previous = points[index];
          return {
            x1: previous.x,
            y1: previous.y,
            x2: point.x,
            y2: point.y,
            ...getActivityLineStyle(Math.max(previous.intensity, point.intensity), isDark),
          };
        }),
      ),
    [points, isDark],
  );

  const markerStartX = side === "left" ? ACTIVITY_GRAPH_PADDING : width - ACTIVITY_GRAPH_PADDING;
  const markerDirection = side === "left" ? 1 : -1;
  // 本文が収まってつまみが動かない場合は、両マーカーをトラック全体に配置する。
  const markerInset = height - thumbHeight < MIN_MARKER_SCROLL_RANGE ? 2 * ACTIVITY_GRAPH_PADDING : thumbHeight;

  const referencePaths = useMemo(() => {
    if (!referenceMarkers.length || height <= 0 || width <= 0) return [];
    return groupReferenceGraphPaths(
      referenceMarkers.map(({ color, position, referenceCount, responseNumber }) => {
        const emphasis = clamp(Math.log2(referenceCount + 1) / 3, 0.3, 1);
        const length = (width - ACTIVITY_GRAPH_PADDING * 2) * (0.22 + emphasis * 0.55);
        return {
          x1: markerStartX,
          x2: markerStartX + markerDirection * length,
          y: getResponseCenterY(position, height, markerInset),
          responseNumber,
          color: getResponseHighlightPalette(color, isDark ? "dark" : "light").accentColor,
          opacity: 0.72 + emphasis * 0.28,
          width: 1.4 + emphasis * 1.2,
        };
      }),
    );
  }, [height, isDark, markerDirection, markerInset, markerStartX, referenceMarkers, width]);

  const linkPoints = useMemo(() => {
    if (!linkMarkers?.length || height <= 0 || width <= 0) return [];
    return linkMarkers.map(({ kind, position, responseKey }) => ({
      kind,
      position,
      responseKey: `${kind}:${responseKey}`,
      y: getResponseCenterY(position, height, markerInset),
    }));
  }, [height, linkMarkers, markerInset, width]);

  if (points.length === 0 && linkPoints.length === 0) return null;
  const singlePoint = points.length === 1 ? points[0] : null;
  const singlePointStyle = singlePoint ? getActivityLineStyle(singlePoint.intensity, isDark) : null;

  return (
    <>
      <Svg pointerEvents="none" width={width} height={height} style={styles.activityGraph}>
        {singlePoint ? (
          <Path
            d={`M ${singlePoint.x} ${singlePoint.y} L ${width - ACTIVITY_GRAPH_PADDING} ${singlePoint.y}`}
            fill="none"
            opacity={singlePointStyle?.opacity}
            stroke={singlePointStyle?.color}
            strokeWidth={singlePointStyle?.width}
            strokeLinecap="butt"
          />
        ) : (
          linePaths.map((line) => (
            <Path
              key={line.key}
              d={line.d}
              fill="none"
              opacity={line.opacity}
              stroke={line.color}
              strokeWidth={line.width}
              strokeLinecap="butt"
              strokeLinejoin="miter"
            />
          ))
        )}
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
      {linkPoints.length > 0 ? (
        <ThreadLinkMarkerPaths
          key={positionKey}
          customLinkColor={customLinkColor}
          height={height}
          isDark={isDark}
          outlineColor={trackBackgroundColor}
          points={linkPoints}
          updateKey={linkMarkerUpdateKey}
          width={width}
          x={markerStartX + markerDirection * LINK_MARKER_CENTER_INSET}
        />
      ) : null}
    </>
  );
});

const styles = StyleSheet.create({
  activityGraph: { ...StyleSheet.absoluteFill, pointerEvents: "none" },
});
