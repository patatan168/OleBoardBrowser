/** 自動スクロールの移動と末尾での新着確認を制御する。 */
import { type RefObject, useEffect, useEffectEvent, useState } from "react";
import { AppState, PixelRatio, Platform } from "react-native";
import { createAutoScrollMotion } from "@/functions/thread/autoScrollMotion";
import type { ThreadVirtualizedListHandle } from "./ThreadVirtualizedList.types";

const END_CHECK_INTERVAL_MS = 250;
const END_TOLERANCE = 0.75;

type Options = {
  /** スレッドと入力中の検索条件を識別するキー。 */
  scope: string;
  listRef: RefObject<ThreadVirtualizedListHandle | null>;
  speed: number;
  refreshIntervalSeconds: number;
  treeMode: boolean;
  available: boolean;
  paused: boolean;
  canRefresh: boolean;
  refresh: () => Promise<void>;
};

/** 表示中のスレッドを一定速度で進め、末尾では位置を保って新着を確認する。 */
export function useThreadAutoScroll({
  scope,
  listRef,
  speed,
  refreshIntervalSeconds,
  treeMode,
  available,
  paused,
  canRefresh,
  refresh,
}: Options) {
  const [activeScope, setActiveScope] = useState<string | null>(null);
  const [waiting, setWaiting] = useState(false);
  const enabled = available && activeScope === scope;
  const readTreeMode = useEffectEvent(() => treeMode);
  const readSpeed = useEffectEvent(() => speed);
  const refreshAtEnd = useEffectEvent(refresh);

  // 条件を元に戻しても再開しないよう、停止時に開始条件と末尾待機を破棄する。
  useEffect(() => {
    if (enabled) return;
    setActiveScope(null);
    setWaiting(false);
  }, [enabled]);

  useEffect(() => {
    if (!enabled || paused) return;

    const refreshIntervalMs = refreshIntervalSeconds * 1000;
    let frame: number | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    // WebのScrollViewは高DPIでもCSSピクセル単位に丸めるため、端数を送ると速度がずれる。
    const density = Platform.OS === "web" ? 1 : PixelRatio.get();
    const motion = createAutoScrollMotion(Platform.OS === "android", density);
    let targetOffset = 0;
    let targetTreeMode = readTreeMode();
    let nextRefresh: number | null = null;
    let atEnd: boolean | null = null;
    let scrollingList: ThreadVirtualizedListHandle | null = null;
    let foreground = AppState.currentState == null || AppState.currentState === "active";

    /** フレームと末尾待機を解除し、一覧の描画を通常状態へ戻す。 */
    function cancelWork() {
      if (frame !== null) cancelAnimationFrame(frame);
      if (timer !== null) clearTimeout(timer);
      frame = timer = null;
      motion.reset();
      nextRefresh = atEnd = null;
      scrollingList?.finishAutoScroll();
      scrollingList = null;
    }

    /** リストの最新の寸法を使い、移動と新着待機を切り替える。 */
    function advance(time: number) {
      frame = timer = null;
      if (!foreground) return;
      const list = listRef.current;
      const position = list?.getResponseScrollPosition();
      if (list && position && position.endOffset - position.offset > END_TOLERANCE) {
        if (atEnd !== false) {
          atEnd = false;
          nextRefresh = null;
          setWaiting(false);
        }
        const currentSpeed = readSpeed();
        if (list.advanceNativeAutoScroll?.(currentSpeed, time, position.offset, position.endOffset)) {
          // 配置待ちや末尾でJSに戻るときは、その時点での実位置から再開する。
          motion.reset();
          targetOffset = position.offset;
          scrollingList = list;
          frame = requestAnimationFrame(advance);
          return;
        }
        const distance = motion.advance(time, currentSpeed);
        if (distance > 0) {
          // 遅れて届いた過去の座標を次の起点にすると逆走する。表示順が変わったら新しい位置から送り直す。
          const currentTreeMode = readTreeMode();
          const continuing = scrollingList === list && targetTreeMode === currentTreeMode;
          const origin = continuing ? Math.max(position.offset, targetOffset) : position.offset;
          targetOffset = Math.min(position.endOffset, origin + distance);
          targetTreeMode = currentTreeMode;
          list.scrollToOffset({ offset: targetOffset, continuous: true, source: "autoScroll" });
          scrollingList = list;
        }
        frame = requestAnimationFrame(advance);
        return;
      }

      motion.reset();
      scrollingList?.finishAutoScroll();
      scrollingList = null;
      if (list && atEnd !== true) {
        atEnd = true;
        setWaiting(true);
        if (canRefresh) nextRefresh = time + refreshIntervalMs;
      }
      if (list && nextRefresh !== null && time >= nextRefresh) {
        nextRefresh = time + refreshIntervalMs;
        void refreshAtEnd();
      }
      timer = setTimeout(() => advance(performance.now()), END_CHECK_INTERVAL_MS);
    }

    const subscription = AppState.addEventListener("change", (state) => {
      if (foreground === (state === "active")) return;
      foreground = state === "active";
      cancelWork();
      if (foreground) frame = requestAnimationFrame(advance);
    });
    if (foreground) frame = requestAnimationFrame(advance);
    return () => {
      subscription.remove();
      cancelWork();
    };
  }, [canRefresh, enabled, listRef, paused, refreshIntervalSeconds]);

  return { enabled, waiting: enabled && waiting, setActiveScope };
}
