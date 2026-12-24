/** 同じ色のリンクマーカーを一つのSVGパスへまとめ、移動中だけ手前に描く。 */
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
import type { ResponseUrlKind } from "@/functions/thread/responseUrl";
import { resolveResponseLinkColor } from "./responseLinkColors";
import {
  resolveThreadLinkMarkerMotion,
  THREAD_LINK_MARKER_DIAMETER,
  type ThreadLinkMarkerPoint,
} from "./threadLinkMarkerMotion";

const AnimatedPath = Animated.createAnimatedComponent(Path);
const LINK_MARKER_MOVE_DURATION = 130;
const MAX_MOTION_STEP_MS = 1000 / 30;
const MOVING_MARKER_OUTLINE_WIDTH = THREAD_LINK_MARKER_DIAMETER + 1.5;

/** 丸印の描画座標と描画順を決めるリンク種別。 */
export type ColoredThreadLinkMarkerPoint = ThreadLinkMarkerPoint & { kind: ResponseUrlKind };

type MarkerGroup = {
  fullPath: string;
  stationaryPath: string;
  moving: { from: number; to: number }[];
};
type MarkerFrame = {
  x: number;
  points: readonly ColoredThreadLinkMarkerPoint[];
  origins: readonly number[] | null;
  groups: Partial<Record<ResponseUrlKind, MarkerGroup>>;
};
type MovingMarkerPaths = { byKind: Partial<Record<ResponseUrlKind, string>>; outline: string };
const EMPTY_MOVING_MARKER_PATHS: MovingMarkerPaths = { byKind: {}, outline: "" };

/** 到達位置のパスをキャッシュし、補間が必要な円だけを手前のパスへ分ける。 */
function prepareMarkerFrame(
  x: number,
  points: readonly ColoredThreadLinkMarkerPoint[],
  origins: readonly number[] | null,
): MarkerFrame {
  "worklet";
  // 長さ0の線を省く描画エンジンでも見えるよう、丸端に画素未満の長さを与える。
  const prefix = `M${x - 0.005} `;
  const groups: MarkerFrame["groups"] = {};
  for (let index = 0; index < points.length; index += 1) {
    const { y, kind } = points[index];
    groups[kind] ??= { fullPath: "", stationaryPath: "", moving: [] };
    const group = groups[kind];
    // 直径の1/4以内で重なる同種の静止点だけを丸端の線へまとめる。
    // 元の点列は保持し、新着時は各点をそれぞれの位置から移す。
    let endY = y;
    if (!origins) {
      while (index + 1 < points.length) {
        const next = points[index + 1];
        if (next.kind !== kind || next.y < endY || next.y - endY > THREAD_LINK_MARKER_DIAMETER / 4) break;
        endY = next.y;
        index++;
      }
    }
    const mark = endY === y ? `${prefix}${y}h0.01` : `M${x} ${y}V${endY}`;
    group.fullPath += mark;
    const from = origins?.[index] ?? y;
    if (from === y) group.stationaryPath += mark;
    else group.moving.push({ from, to: y });
  }
  return { x, points, origins, groups };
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
    const fraction = Math.min(1, elapsed / LINK_MARKER_MOVE_DURATION);
    progress.set(fraction === 1 ? 1 : ease(fraction));
    if (fraction < 1) requestAnimationFrame(draw);
  };
  requestAnimationFrame(draw);
}

/** 縦に移動する丸のパスを一度作り、重なりを分ける縁の描画にも使う。 */
function getMovingMarkerPaths(frame: MarkerFrame, progress: number): MovingMarkerPaths {
  "worklet";
  if (progress >= 1) return EMPTY_MOVING_MARKER_PATHS;
  const prefix = `M${frame.x - 0.005} `;
  const byKind: MovingMarkerPaths["byKind"] = {};
  let outline = "";
  for (const kind of Object.keys(frame.groups) as ResponseUrlKind[]) {
    const group = frame.groups[kind];
    if (!group?.moving.length) continue;
    let path = "";
    for (const { from, to } of group.moving) {
      const y = Math.round((from + (to - from) * progress) * 100) / 100;
      path += `${prefix}${y}h0.01`;
    }
    byKind[kind] = path;
    outline += path;
  }
  return { byKind, outline };
}

/** 一色分の静止中または移動中の丸を描く。 */
const MarkerPath = memo(function MarkerPath({
  color,
  frame,
  initialPath,
  kind,
  movingLayer,
  movingPaths,
  active,
}: {
  color: string;
  frame: SharedValue<MarkerFrame>;
  initialPath: string;
  kind: ResponseUrlKind;
  movingLayer: boolean;
  movingPaths: Readonly<SharedValue<MovingMarkerPaths>>;
  active: Readonly<SharedValue<boolean>>;
}) {
  const animatedProps = useAnimatedProps<PathProps>(() => {
    if (movingLayer) return { d: movingPaths.get().byKind[kind] ?? "" };
    const group = frame.get().groups[kind];
    return { d: group ? (active.get() ? group.stationaryPath : group.fullPath) : initialPath };
  });
  return (
    <AnimatedPath
      animatedProps={animatedProps}
      fill="none"
      stroke={color}
      strokeWidth={THREAD_LINK_MARKER_DIAMETER}
      strokeLinecap="round"
    />
  );
});

/** 新着を到達位置へ描き、既存の丸印は重なっても見えるよう手前のレイヤーで補間する。 */
export function ThreadLinkMarkerPaths({
  customLinkColor,
  outlineColor,
  height,
  isDark,
  points,
  updateKey,
  width,
  x,
}: {
  customLinkColor?: string;
  outlineColor: string;
  height: number;
  isDark: boolean;
  points: readonly ColoredThreadLinkMarkerPoint[];
  updateKey?: object;
  width: number;
  x: number;
}) {
  const target = useMemo(() => prepareMarkerFrame(x, points, null), [points, x]);
  const frame = useSharedValue(target);
  const progress = useSharedValue(1);
  const generation = useSharedValue(0);
  const active = useDerivedValue(() => progress.get() < 1);
  const movingPaths = useDerivedValue(() => getMovingMarkerPaths(frame.get(), progress.get()));
  const outlineProps = useAnimatedProps<PathProps>(() => ({ d: movingPaths.get().outline }));
  const reduceMotion = useReducedMotion();
  const lastCommit = useRef({ target, updateKey, x, revision: 0 });
  const revision = useSharedValue(0);
  const [settledKey, setSettledKey] = useState(updateKey);

  /** 移動中の再計測や連続更新をまたいだ古い完了通知は無視する。 */
  const finishMotion = useCallback((completed: number) => {
    const latest = lastCommit.current;
    if (latest.revision === completed) setSettledKey(latest.updateKey);
  }, []);
  useAnimatedReaction(
    () => (progress.get() === 1 ? revision.get() : 0),
    (completed, previous) => {
      if (completed && completed !== previous) scheduleOnRN(finishMotion, completed);
    },
  );

  useLayoutEffect(() => () => generation.set((current) => current + 1), [generation]);

  useLayoutEffect(() => {
    const previous = lastCommit.current;
    const nextRevision = previous.revision + Number(previous.target !== target);
    lastCommit.current = { target, updateKey, x, revision: nextRevision };
    // 同じDATでの絞り込み・高さ変更は静止画のまま更新し、丸印をUIスレッドへ転送しない。
    if (previous.updateKey === settledKey && updateKey === settledKey) return;
    if (previous.target === target) {
      if (previous.updateKey === settledKey) setSettledKey(updateKey);
      return;
    }

    scheduleOnUI(
      (next, nextX, listUpdated, sameColumn, motionReduced, previousStatic) => {
        "worklet";
        revision.set(nextRevision);
        const current = previousStatic ?? frame.get();
        const amount = progress.get();
        // つまみ高の実測が後から届いても、表示中の位置を起点にする。
        const animate = !motionReduced && sameColumn && listUpdated;
        const { origins, restart } = resolveThreadLinkMarkerMotion(
          current.points,
          current.origins,
          amount,
          next.points,
          animate,
        );
        frame.set(!motionReduced && origins ? prepareMarkerFrame(nextX, next.points, origins) : next);
        if (!motionReduced && restart && origins) {
          const request = generation.get() + 1;
          generation.set(request);
          progress.set(0);
          startMarkerMotion(progress, generation, request);
        } else if (motionReduced || !origins) {
          generation.set(generation.get() + 1);
          progress.set(1);
        }
      },
      target,
      x,
      previous.updateKey !== updateKey,
      x === previous.x,
      reduceMotion,
      // 静止中の最新位置を、新着のアニメーション開始時だけ渡す。
      previous.updateKey === settledKey ? previous.target : null,
    );
  }, [frame, generation, progress, reduceMotion, revision, settledKey, target, updateKey, x]);

  const kinds = Object.keys(target.groups) as ResponseUrlKind[];
  // AnimatedPath の初期 d は更新前のまま残る。移動後は確定した座標を通常の SVG に渡す。
  if (settledKey === updateKey) {
    return (
      <Svg pointerEvents="none" width={width} height={height} style={styles.overlay}>
        {kinds.map((kind) => (
          <Path
            key={kind}
            d={target.groups[kind]?.fullPath}
            fill="none"
            stroke={resolveResponseLinkColor(kind, isDark, customLinkColor)}
            strokeWidth={THREAD_LINK_MARKER_DIAMETER}
            strokeLinecap="round"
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
          {movingLayer ? (
            <AnimatedPath
              animatedProps={outlineProps}
              fill="none"
              stroke={outlineColor}
              strokeWidth={MOVING_MARKER_OUTLINE_WIDTH}
              strokeLinecap="round"
            />
          ) : null}
          {kinds.map((kind) => (
            <MarkerPath
              key={kind}
              active={active}
              color={resolveResponseLinkColor(kind, isDark, customLinkColor)}
              frame={frame}
              initialPath={target.groups[kind]?.fullPath ?? ""}
              kind={kind}
              movingLayer={movingLayer}
              movingPaths={movingPaths}
            />
          ))}
        </Svg>
      ))}
    </>
  );
}

const styles = StyleSheet.create({
  overlay: { ...StyleSheet.absoluteFill, pointerEvents: "none" },
  movingOverlay: { zIndex: 1 },
});
