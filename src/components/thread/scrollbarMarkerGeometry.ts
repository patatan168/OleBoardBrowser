/** スクロールバーの静止時と移動中で同じSVG形状を使う。 */
import type { ResponseUrlKind } from "@/functions/thread/responseUrl";
import { THREAD_MARKER_SIZE, type ThreadScrollbarMarkerPoint } from "./threadScrollbarMarkerMotion";

export type MarkerKind = ResponseUrlKind | "own" | "reply";
export type MarkerShape = "round" | "left" | "right";

// 幅と高さの比を5対6に保ち、三角の面積をリンクの丸の1.5倍にする。
const CIRCLE_AREA = Math.PI * (THREAD_MARKER_SIZE / 2) ** 2;
const TRIANGLE_AREA = CIRCLE_AREA * 1.5;
const TRIANGLE_WIDTH = Math.sqrt((TRIANGLE_AREA * 5) / 3);
const TRIANGLE_HALF_HEIGHT = TRIANGLE_AREA / TRIANGLE_WIDTH;
export const TRIANGLE_STROKE = 0.35;
// 線の中心を各辺から線幅の半分だけ内側に置き、縁を含む三角の外形を保つ。
const TRIANGLE_INRADIUS = TRIANGLE_AREA / (TRIANGLE_HALF_HEIGHT + Math.hypot(TRIANGLE_WIDTH, TRIANGLE_HALF_HEIGHT));
const TRIANGLE_PATH_SCALE = 1 - TRIANGLE_STROKE / (2 * TRIANGLE_INRADIUS);
/** 描画座標と配色を決めるマーカー種別。 */
export type ColoredThreadScrollbarMarkerPoint = ThreadScrollbarMarkerPoint & { kind: MarkerKind };

type MarkerGroup = {
  fullPath: string;
  stationaryPath: string;
  // 移動する印の始点・終点。密集した丸は最後の印の始点・終点も続けて格納する。
  moving: number[];
};
export type MarkerFrame = {
  prefix: string;
  suffix: string;
  shape: MarkerShape;
  x: number;
  origins: readonly number[] | null;
  groups: Partial<Record<MarkerKind, MarkerGroup>>;
};
export type MovingMarkerPaths = { byKind: Partial<Record<MarkerKind, string>>; outline: string };
const EMPTY_MOVING_MARKER_PATHS: MovingMarkerPaths = { byKind: {}, outline: "" };

/** 座標の固定部分は列ごとに一度だけ組み立て、各フレームでは高さだけを差し替える。 */
function markerTemplate(x: number, shape: MarkerShape) {
  "worklet";
  // 長さ0の線を省く描画エンジンでも丸端を描けるようにする。
  if (shape === "round") return { prefix: `M${x - 0.005} `, suffix: "h0.01" };
  const direction = shape === "right" ? 1 : -1;
  // SVGの単精度座標より細かい桁は転送しない。
  const base = x - (direction * (TRIANGLE_WIDTH - TRIANGLE_STROKE)) / 2;
  const dx = direction * TRIANGLE_WIDTH * TRIANGLE_PATH_SCALE;
  const h = TRIANGLE_HALF_HEIGHT * TRIANGLE_PATH_SCALE;
  return {
    prefix: `M${(base + dx).toFixed(7)} `,
    suffix: `l${(-dx).toFixed(7)} ${h.toFixed(7)}v-${(2 * h).toFixed(7)}Z`,
  };
}

/** 丸を結べるのは同じ色で、移動前後とも直径の1/4以内に並んでいる場合だけ。 */
function touches(start: number, end: number) {
  "worklet";
  return end >= start && end - start <= THREAD_MARKER_SIZE / 4;
}

/** 静止時と補間中の丸端を揃える。三角や孤立点は元の形を使う。 */
function markerPath(frame: MarkerFrame, y: number, endY: number) {
  "worklet";
  return endY === y ? frame.prefix + y + frame.suffix : `M${frame.x} ${y}V${endY}`;
}

/** 同じ色の連続した丸を1本の線にする。移動があるときは始点でも連続しているか確認する。 */
function runEnd(
  points: readonly ColoredThreadScrollbarMarkerPoint[],
  index: number,
  origins: readonly number[] | null,
) {
  "worklet";
  const first = points[index];
  const moving = origins !== null && origins[index] !== first.y;
  while (index + 1 < points.length) {
    const next = points[index + 1];
    if (next.kind !== first.kind || !touches(points[index].y, next.y)) break;
    if (origins && ((origins[index + 1] !== next.y) !== moving || !touches(origins[index], origins[index + 1]))) break;
    index++;
  }
  return index;
}

/** 静止パスを一度だけ作り、移動中のフレームにも到達位置として再利用する。 */
export function prepareMarkerFrame(
  x: number,
  points: readonly ColoredThreadScrollbarMarkerPoint[],
  shape: MarkerShape,
): MarkerFrame {
  const frame: MarkerFrame = { ...markerTemplate(x, shape), shape, x, origins: null, groups: {} };
  for (let i = 0; i < points.length; i++) {
    const { kind, y } = points[i];
    frame.groups[kind] ??= { fullPath: "", stationaryPath: "", moving: [] };
    const group = frame.groups[kind];
    if (shape === "round") i = runEnd(points, i, null);
    group.fullPath += markerPath(frame, y, points[i].y);
  }
  return frame;
}

/** 描画に必要な数値だけをまとめ、レスの識別子や位置オブジェクトをUI側に保持しない。 */
export function prepareMovingFrame(
  target: MarkerFrame,
  points: readonly ColoredThreadScrollbarMarkerPoint[],
  origins: readonly number[],
): MarkerFrame {
  "worklet";
  const groups: MarkerFrame["groups"] = {};
  for (let i = 0; i < points.length; i++) {
    const { kind, y } = points[i];
    groups[kind] ??= {
      fullPath: target.groups[kind]?.fullPath ?? "",
      stationaryPath: "",
      moving: [],
    };
    const group = groups[kind];
    const from = origins[i];
    if (target.shape === "round") i = runEnd(points, i, origins);
    if (from === y) group.stationaryPath += markerPath(target, y, points[i].y);
    else {
      group.moving.push(from, y);
      if (target.shape === "round") group.moving.push(origins[i], points[i].y);
    }
  }
  return { ...target, origins, groups };
}

/** 動きが完了するまで静止時と同じ精度で補間する。 */
function interpolate(from: number, to: number, progress: number) {
  "worklet";
  return Math.round((from + (to - from) * progress) * 100) / 100;
}

/** 同色で一緒に動く縦線は両端だけ補間し、丸の縁にも同じパスを使う。 */
export function getMovingMarkerPaths(frame: MarkerFrame | null, progress: number): MovingMarkerPaths {
  "worklet";
  if (!frame || progress >= 1) return EMPTY_MOVING_MARKER_PATHS;
  const byKind: MovingMarkerPaths["byKind"] = {};
  const round = frame.shape === "round";
  let outline = "";
  for (const kind of Object.keys(frame.groups) as MarkerKind[]) {
    const moving = frame.groups[kind]?.moving;
    if (!moving?.length) continue;
    let path = "";
    for (let i = 0; i < moving.length; i += round ? 4 : 2) {
      const y = interpolate(moving[i], moving[i + 1], progress);
      const endY = round ? interpolate(moving[i + 2], moving[i + 3], progress) : y;
      path += markerPath(frame, y, endY);
    }
    byKind[kind] = path;
    if (round) outline += path;
  }
  return { byKind, outline };
}
