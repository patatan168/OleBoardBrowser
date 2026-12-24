/** スクロールマップの勢いグラフと安価バーをまとめ、SVG要素数を抑える。 */
import type { ThreadScrollbarSide } from "@/functions/settings/interactionSettings";
import type { ThreadActivityBin } from "./threadActivity";

export const ACTIVITY_GRAPH_PADDING = 4;

export type ActivityGraphSegment = Readonly<{
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  opacity: number;
  width: number;
}>;

/** レス順を縦軸、勢いを横軸にして、隣り合う区間の強い方の色で線を結ぶ。 */
export function createActivityGraphPaths(
  bins: readonly ThreadActivityBin[],
  width: number,
  height: number,
  side: ThreadScrollbarSide,
  styleFor: (intensity: number) => Pick<ActivityGraphSegment, "color" | "opacity" | "width">,
) {
  if (!bins.length || width <= 0 || height <= 0) return [];
  const graphWidth = Math.max(1, width - ACTIVITY_GRAPH_PADDING * 2);
  const graphHeight = Math.max(1, height - ACTIVITY_GRAPH_PADDING * 2);
  const x = (intensity: number) => ACTIVITY_GRAPH_PADDING + (side === "left" ? intensity : 1 - intensity) * graphWidth;
  // 1区間では同じ強度で上端から下端まで描く。
  const count = Math.max(1, bins.length - 1);
  const segments: ActivityGraphSegment[] = [];
  let x1 = x(bins[0].intensity);
  let y1 = ACTIVITY_GRAPH_PADDING;
  for (let i = 0; i < count; i++) {
    const start = bins[i].intensity;
    const end = bins[i + 1]?.intensity ?? start;
    const x2 = x(end);
    const y2 = ACTIVITY_GRAPH_PADDING + ((i + 1) / count) * graphHeight;
    segments.push({ x1, y1, x2, y2, ...styleFor(Math.max(start, end)) });
    x1 = x2;
    y1 = y2;
  }
  return groupActivityGraphPaths(segments);
}

/** 独立した線分の端点を維持し、同じ色・太さ・透明度の線だけを1つのPathへ集約する。 */
export function groupActivityGraphPaths(segments: readonly ActivityGraphSegment[]) {
  const paths = new Map<string, { key: string; d: string; color: string; opacity: number; width: number }>();
  for (const { x1, y1, x2, y2, color, opacity, width } of segments) {
    const key = JSON.stringify([color, opacity, width]);
    const d = `M ${x1} ${y1} L ${x2} ${y2}`;
    const existing = paths.get(key);
    if (existing) existing.d += ` ${d}`;
    else paths.set(key, { key, d, color, opacity, width });
  }
  return [...paths.values()];
}

type ReferenceGraphSegment = Omit<ActivityGraphSegment, "y1" | "y2"> & { y: number; responseNumber: number };

/** 色・透明度・太さが同じ安価バーをまとめ、重なるバーの重ね順は維持する。 */
export function groupReferenceGraphPaths(segments: readonly ReferenceGraphSegment[]) {
  const paths: { responseNumber: number; d: string; color: string; opacity: number; width: number }[] = [];
  const pathsByStyle = new Map<string, (typeof paths)[number]>();
  let previousBottom = -Infinity;
  for (const { x1, x2, y, responseNumber, color, opacity, width } of segments) {
    const style = `${color}/${opacity}/${width}`;
    const d = `M${x1} ${y}H${x2}`;
    const existing = pathsByStyle.get(style);
    // 1dpの余白を含め、先行するどの線とも描画領域が重ならない場合だけ前のパスへ移す。
    if (existing && y - width / 2 > previousBottom + 1) {
      existing.d += d;
    } else {
      const path = { responseNumber, d, color, opacity, width };
      paths.push(path);
      pathsByStyle.set(style, path);
    }
    previousBottom = Math.max(previousBottom, y + width / 2);
  }
  return paths;
}
