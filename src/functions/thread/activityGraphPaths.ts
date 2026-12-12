/** スクロールマップの勢いグラフと安価バーをまとめ、SVG要素数を抑える。 */
export type ActivityGraphSegment = Readonly<{
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  opacity: number;
  width: number;
}>;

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
