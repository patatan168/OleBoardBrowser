/** 同じ色のマーカーを一つのSVGパスへまとめ、移動中だけ手前に描く。 */
import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { StyleSheet } from "react-native";
import Animated, {
  Easing,
  type SharedValue,
  useAnimatedProps,
  useAnimatedReaction,
  useDerivedValue,
  useReducedMotion,
  useSharedValue,
} from "react-native-reanimated";
import Svg, { Path, type PathProps } from "react-native-svg";
import { scheduleOnRN, scheduleOnUI } from "react-native-worklets";
import { resolveResponseLinkColor } from "./responseLinkColors";
import {
  type ColoredThreadScrollbarMarkerPoint,
  getMovingMarkerPaths,
  type MarkerFrame,
  type MarkerKind,
  type MarkerShape,
  type MovingMarkerPaths,
  prepareMarkerFrame,
  prepareMovingFrame,
  TRIANGLE_STROKE,
} from "./scrollbarMarkerGeometry";
import { resolveThreadScrollbarMarkerMotion, THREAD_MARKER_SIZE } from "./threadScrollbarMarkerMotion";

/** 自分と返信の色を固定し、丸印は本文リンクの色に合わせる。 */
function resolveMarkerColor(kind: MarkerKind, isDark: boolean, customLinkColor?: string) {
  if (kind === "own") return isDark ? "#ff6262" : "#dc2626";
  if (kind === "reply") return isDark ? "#4ade80" : "#15803d";
  return resolveResponseLinkColor(kind, isDark, customLinkColor);
}

const AnimatedPath = Animated.createAnimatedComponent(Path);
const MARKER_MOVE_DURATION = 130;
const MAX_MOTION_STEP_MS = 1000 / 30;
const MOVING_MARKER_OUTLINE_WIDTH = THREAD_MARKER_SIZE + 1.5;

/** 三角は背景色で縁取り、丸は線の両端を丸めて密集時にも連結できるようにする。 */
function markerPaint(shape: MarkerShape, color: string, outlineColor: string): PathProps {
  return shape === "round"
    ? { fill: "none", stroke: color, strokeWidth: THREAD_MARKER_SIZE, strokeLinecap: "round" }
    : { fill: color, stroke: outlineColor, strokeWidth: TRIANGLE_STROKE, strokeOpacity: 0.85, strokeLinejoin: "miter" };
}

/** UIが長いフレームを挟んでも、1回で移動全体を飛ばさずに描く。 */
function startMarkerMotion(progress: SharedValue<number>, generation: SharedValue<number>, request: number) {
  "worklet";
  // 長い距離を移すときも中間のフレームへ移動量を分散する。
  const ease = Easing.bezier(0.42, 0, 0.58, 1).factory();
  let elapsed = 0;
  let previousTime: number | undefined;
  /** 描画できたフレームの間隔で補間を進め、次の要求があれば旧処理を止める。 */
  const draw = (time: number) => {
    if (generation.get() !== request) return;
    if (previousTime !== undefined) elapsed += Math.min(Math.max(0, time - previousTime), MAX_MOTION_STEP_MS);
    previousTime = time;
    const fraction = Math.min(1, elapsed / MARKER_MOVE_DURATION);
    progress.set(fraction === 1 ? 1 : ease(fraction));
    if (fraction < 1) requestAnimationFrame(draw);
  };
  requestAnimationFrame(draw);
}

/** 一色分の静止中または移動中の印を描く。 */
const MarkerPath = memo(function MarkerPath({
  color,
  outlineColor,
  shape,
  frame,
  initialPath,
  kind,
  movingLayer,
  movingPaths,
  active,
}: {
  color: string;
  outlineColor: string;
  shape: MarkerShape;
  frame: SharedValue<MarkerFrame | null>;
  initialPath: string;
  kind: MarkerKind;
  movingLayer: boolean;
  movingPaths: Readonly<SharedValue<MovingMarkerPaths>>;
  active: Readonly<SharedValue<boolean>>;
}) {
  const animatedProps = useAnimatedProps<PathProps>(() => {
    if (movingLayer) return { d: movingPaths.get().byKind[kind] ?? "" };
    const current = frame.get();
    const group = current?.groups[kind];
    return { d: group ? (active.get() && current?.origins ? group.stationaryPath : group.fullPath) : initialPath };
  });
  return <AnimatedPath animatedProps={animatedProps} {...markerPaint(shape, color, outlineColor)} />;
});

/** 新着を到達位置へ描き、既存のマーカーは重なっても見えるよう手前のレイヤーで補間する。 */
export const ThreadScrollbarMarkerPaths = memo(function ThreadScrollbarMarkerPaths({
  shape = "round",
  customLinkColor,
  outlineColor,
  height,
  isDark,
  points,
  updateKey,
  width,
  x,
}: {
  shape?: MarkerShape;
  customLinkColor?: string;
  outlineColor: string;
  height: number;
  isDark: boolean;
  points: readonly ColoredThreadScrollbarMarkerPoint[];
  updateKey?: object;
  width: number;
  x: number;
}) {
  const target = useMemo(() => prepareMarkerFrame(x, points, shape), [points, shape, x]);
  const snapshot = useMemo(() => ({ target, points, updateKey }), [target, points, updateKey]);
  const [settled, setSettled] = useState<typeof snapshot | null>(snapshot);
  const [initialFrame, setInitialFrame] = useState<MarkerFrame | null>(null);
  const reduceMotion = useReducedMotion();
  // 静止中の追記は描画前に判定し、移動しない更新ではAnimatedPathを一瞬もマウントしない。
  const transition = useMemo(() => {
    if (
      !settled ||
      reduceMotion ||
      settled.updateKey === updateKey ||
      settled.target.x !== x ||
      settled.target.shape !== shape
    )
      return null;
    const { origins } = resolveThreadScrollbarMarkerMotion(settled.points, null, 1, points, true);
    return origins ? prepareMovingFrame(target, points, origins) : null;
  }, [points, reduceMotion, settled, shape, target, updateKey, x]);
  const stationary = settled !== null && !transition;
  const frame = useSharedValue<MarkerFrame | null>(null);
  const progress = useSharedValue(1);
  const generation = useSharedValue(0);
  const active = useDerivedValue(() => progress.get() < 1);
  const movingPaths = useDerivedValue(() => getMovingMarkerPaths(frame.get(), progress.get()));
  const outlineProps = useAnimatedProps<PathProps>(() => ({ d: movingPaths.get().outline }));
  const lastCommit = useRef({ snapshot, revision: 0 });
  const revision = useSharedValue(0);

  /** 移動中の再計測や連続更新をまたいだ古い完了通知は無視する。 */
  const finishMotion = useCallback((completed: number) => {
    const latest = lastCommit.current;
    if (latest.revision === completed) {
      setSettled(latest.snapshot);
      setInitialFrame(null);
    }
  }, []);
  useAnimatedReaction(
    () => (progress.get() === 1 ? revision.get() : 0),
    (completed, previous) => {
      if (completed && completed !== previous) scheduleOnRN(finishMotion, completed);
    },
  );

  useLayoutEffect(() => () => generation.set((current) => current + 1), [generation]);

  useLayoutEffect(() => {
    const previous = lastCommit.current.snapshot;
    const nextRevision = lastCommit.current.revision + Number(previous.target !== target);
    lastCommit.current = { snapshot, revision: nextRevision };
    if (stationary) {
      if (settled !== snapshot) setSettled(snapshot);
      return;
    }
    if (previous.target === target) return;

    // 最初の移動は計算済みのパスと数値だけ転送する。途中で更新された場合だけ
    // UI上の最新進捗と前後のレスを照合し、アニメーションの連続性を保つ。
    if (transition) {
      setInitialFrame(previous.target);
      setSettled(null);
    }
    scheduleOnUI(
      (next: MarkerFrame, interrupted: { before: typeof points; after: typeof points; animate: boolean } | null) => {
        "worklet";
        revision.set(nextRevision);
        let restart = true;
        let current = next;
        if (interrupted) {
          const motion = resolveThreadScrollbarMarkerMotion(
            interrupted.before,
            frame.get()?.origins ?? null,
            progress.get(),
            interrupted.after,
            interrupted.animate,
          );
          restart = motion.restart;
          if (!reduceMotion && motion.origins) current = prepareMovingFrame(next, interrupted.after, motion.origins);
        }
        frame.set(current);
        if (restart && current.origins) {
          const request = generation.get() + 1;
          generation.set(request);
          progress.set(0);
          startMarkerMotion(progress, generation, request);
        } else if (!current.origins) {
          generation.set(generation.get() + 1);
          progress.set(1);
        }
      },
      transition ?? target,
      transition
        ? null
        : {
            before: previous.points,
            after: points,
            animate:
              !reduceMotion &&
              previous.target.x === x &&
              previous.target.shape === shape &&
              previous.updateKey !== updateKey,
          },
    );
  }, [
    frame,
    generation,
    points,
    progress,
    reduceMotion,
    revision,
    settled,
    shape,
    snapshot,
    stationary,
    target,
    transition,
    updateKey,
    x,
  ]);

  // 通常のSVGに戻ってから、UI側の補間データを解放する。
  useLayoutEffect(() => {
    if (stationary && lastCommit.current.revision > 0) frame.set(null);
  }, [frame, stationary]);

  const kinds = Object.keys(target.groups) as MarkerKind[];
  // AnimatedPath の初期 d は更新前のまま残る。移動後は確定した座標を通常の SVG に渡す。
  if (stationary) {
    return (
      <Svg pointerEvents="none" width={width} height={height} style={styles.overlay}>
        {kinds.map((kind) => (
          <Path
            key={kind}
            d={target.groups[kind]?.fullPath}
            {...markerPaint(shape, resolveMarkerColor(kind, isDark, customLinkColor), outlineColor)}
          />
        ))}
      </Svg>
    );
  }
  return (
    <>
      {[false, true].map((movingLayer) => (
        <Svg
          key={movingLayer ? "moving" : "stationary"}
          pointerEvents="none"
          width={width}
          height={height}
          style={[styles.overlay, movingLayer && styles.movingOverlay]}
        >
          {movingLayer && shape === "round" ? (
            <AnimatedPath
              animatedProps={outlineProps}
              fill="none"
              stroke={outlineColor}
              strokeWidth={MOVING_MARKER_OUTLINE_WIDTH}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ) : null}
          {kinds.map((kind) => (
            <MarkerPath
              key={kind}
              shape={shape}
              outlineColor={outlineColor}
              active={active}
              color={resolveMarkerColor(kind, isDark, customLinkColor)}
              frame={frame}
              initialPath={
                (initialFrame ?? settled?.target)?.groups[kind]?.fullPath ?? target.groups[kind]?.fullPath ?? ""
              }
              kind={kind}
              movingLayer={movingLayer}
              movingPaths={movingPaths}
            />
          ))}
        </Svg>
      ))}
    </>
  );
});

const styles = StyleSheet.create({
  overlay: { ...StyleSheet.absoluteFill, pointerEvents: "none" },
  movingOverlay: { zIndex: 1 },
});
