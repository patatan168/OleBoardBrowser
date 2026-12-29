/** スクロールマップの勢いグラフと安価バーをまとめ、SVG要素数を抑える。 */
import type { ThreadScrollbarSide } from "@/functions/settings/interactionSettings";
import type { ThreadActivityBin } from "./threadActivity";

export const ACTIVITY_GRAPH_PADDING = 4;

type LineStyle = Readonly<{ color: string; opacity: number; width: number }>;
type ActivityLevel = "low" | "medium" | "high" | "veryHigh";
type ActivityPath = LineStyle & { key: ActivityLevel; d: string };

/** 隣り合う区間の強い方に合わせ、テーマ共通の境界で線のスタイルを選ぶ。 */
function getActivityLevel(intensity: number): ActivityLevel {
  if (intensity >= 0.82) return "veryHigh";
  if (intensity >= 0.62) return "high";
  return intensity >= 0.46 ? "medium" : "low";
}

/** 同じ強度帯の連続区間は頂点を共有し、離れた区間は同じPath内で描き始めを分ける。 */
export function createActivityGraphPaths(
  bins: readonly ThreadActivityBin[],
  width: number,
  height: number,
  side: ThreadScrollbarSide,
  styles: Readonly<Record<ActivityLevel, LineStyle>>,
): ActivityPath[] {
  if (!bins.length || width <= 0 || height <= 0) return [];
  const graphWidth = Math.max(1, width - ACTIVITY_GRAPH_PADDING * 2);
  const graphHeight = Math.max(1, height - ACTIVITY_GRAPH_PADDING * 2);
  const x = (intensity: number) => ACTIVITY_GRAPH_PADDING + (side === "left" ? intensity : 1 - intensity) * graphWidth;
  const count = Math.max(1, bins.length - 1);
  const paths: ActivityPath[] = [];
  const byLevel: Partial<Record<ActivityLevel, ActivityPath>> = {};
  let previous: ActivityPath | undefined;
  let start = bins[0].intensity;
  let x1 = x(start);
  let y1 = ACTIVITY_GRAPH_PADDING;
  for (let i = 1; i <= count; i++) {
    const end = bins[i]?.intensity ?? start;
    // 勢いが一定の縦線は両端だけ残す。折れ曲がる位置は動かさない。
    if (start === end && bins[i + 1]?.intensity === end) continue;
    const key = getActivityLevel(Math.max(start, end));
    let path = byLevel[key];
    if (!path) {
      path = { key, ...styles[key], d: "" };
      byLevel[key] = path;
      paths.push(path);
    }
    const x2 = x(end);
    const y2 = ACTIVITY_GRAPH_PADDING + (i / count) * graphHeight;
    if (path !== previous) path.d += `M${x1} ${y1}`;
    path.d += x1 === x2 ? `V${y2}` : `L${x2} ${y2}`;
    previous = path;
    start = end;
    x1 = x2;
    y1 = y2;
  }
  return paths;
}

type ReferenceGraphSegment = LineStyle & { x1: number; x2: number; y: number; responseNumber: number };

/**
 * 同じ不透明色で横幅が一致する連続した安価バーだけを、同じ外形の矩形へまとめる。
 * 半透明や色違いの重なりは描画順が必要なので、境界をまたいで結合しない。
 */
export function mergeOpaqueReferenceBars(segments: readonly ReferenceGraphSegment[]): readonly ReferenceGraphSegment[] {
  let merged: ReferenceGraphSegment[] | undefined;
  for (let i = 0; i < segments.length; i++) {
    const first = segments[i];
    let end = i;
    if (first.opacity === 1) {
      while (end + 1 < segments.length) {
        const next = segments[end + 1];
        const previous = segments[end];
        if (
          next.y < previous.y ||
          next.y - previous.y > first.width ||
          next.opacity !== 1 ||
          next.color !== first.color ||
          next.width !== first.width ||
          next.x1 !== first.x1 ||
          next.x2 !== first.x2
        )
          break;
        end++;
      }
    }
    if (end === i) {
      merged?.push(first);
      continue;
    }
    merged ??= segments.slice(0, i);
    const span = segments[end].y - first.y;
    merged.push({ ...first, y: first.y + span / 2, width: first.width + span });
    i = end;
  }
  return merged ?? segments;
}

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

/** 人気安価の全辺を外側へ広げ、密集した横線でも縁を一度だけ描く背景パスを作る。 */
export function createReferenceOutlinePath(segments: readonly ReferenceGraphSegment[], inset: number) {
  let path = "";
  for (let i = 0; i < segments.length; i++) {
    const { x1, x2, y, width } = segments[i];
    const left = Math.min(x1, x2) - inset;
    const right = Math.max(x1, x2) + inset;
    const halfHeight = width / 2 + inset;
    let top = y - halfHeight;
    let bottom = y + halfHeight;
    // 背景色の縁は全色共通。バー本体が半透明でも、幅が揃った縁の重なりは一度で描ける。
    while (i + 1 < segments.length) {
      const next = segments[i + 1];
      if (next.x1 !== x1 || next.x2 !== x2) break;
      const nextHalf = next.width / 2 + inset;
      const nextTop = next.y - nextHalf;
      const nextBottom = next.y + nextHalf;
      if (nextTop > bottom || nextBottom < top) break;
      top = Math.min(top, nextTop);
      bottom = Math.max(bottom, nextBottom);
      i++;
    }
    path += `M${left} ${top}H${right}V${bottom}H${left}Z`;
  }
  return path;
}
