import { type RefObject, useEffect, useEffectEvent, useState } from "react";
import { AppState } from "react-native";
import type { ThreadVirtualizedListHandle } from "./ThreadVirtualizedList.types";

export const MIN_AUTO_SCROLL_SPEED = 20;
export const MAX_AUTO_SCROLL_SPEED = 240;
const POLL_INTERVAL_MS = 15_000;
const END_CHECK_INTERVAL_MS = 250;
const END_TOLERANCE = 0.75;

type Options = {
  url: string;
  listRef: RefObject<ThreadVirtualizedListHandle | null>;
  available: boolean;
  paused: boolean;
  canRefresh: boolean;
  refresh: () => Promise<void>;
};

/** 表示中のスレッドを一定速度で進め、末尾では位置を保って新着を確認する。 */
export function useThreadAutoScroll({ url, listRef, available, paused, canRefresh, refresh }: Options) {
  const [activeUrl, setActiveUrl] = useState<string | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [speed, setSpeed] = useState(60);
  const enabled = available && activeUrl === url;
  const readSpeed = useEffectEvent(() => speed);
  const refreshAtEnd = useEffectEvent(refresh);

  useEffect(() => {
    if (!available) setActiveUrl(null);
  }, [available]);

  useEffect(() => {
    if (!enabled || paused) return;

    let frame: number | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let previousTime: number | null = null;
    let distance = 0;
    let nextRefresh: number | null = null;
    let atEnd: boolean | null = null;
    let scrollingList: ThreadVirtualizedListHandle | null = null;
    let foreground = AppState.currentState == null || AppState.currentState === "active";

    /** フレームと末尾待機を解除し、一覧の描画を通常状態へ戻す。 */
    function cancelWork() {
      if (frame !== null) cancelAnimationFrame(frame);
      if (timer !== null) clearTimeout(timer);
      frame = timer = previousTime = null;
      distance = 0;
      nextRefresh = atEnd = null;
      scrollingList?.finishAutoScroll();
      scrollingList = null;
    }

    /** リストの最新の寸法を使い、移動と新着待機を切り替える。 */
    function advance(time: number) {
      frame = timer = null;
      if (!foreground) return;
      const list = listRef.current;
      const position = list?.getAutoScrollPosition();
      if (list && position && position.endOffset - position.offset > END_TOLERANCE) {
        if (atEnd !== false) {
          atEnd = false;
          nextRefresh = null;
          setWaiting(false);
        }
        if (previousTime !== null) distance += (Math.min(time - previousTime, 50) * readSpeed()) / 1000;
        previousTime = time;
        if (distance >= 1) {
          const step = Math.floor(distance);
          distance -= step;
          list.scrollToOffset({ offset: Math.min(position.endOffset, position.offset + step), continuous: true });
          scrollingList = list;
        }
        frame = requestAnimationFrame(advance);
        return;
      }

      previousTime = null;
      distance = 0;
      scrollingList?.finishAutoScroll();
      scrollingList = null;
      if (list && atEnd !== true) {
        atEnd = true;
        setWaiting(true);
        if (canRefresh) nextRefresh = time + POLL_INTERVAL_MS;
      }
      if (list && nextRefresh !== null && time >= nextRefresh) {
        nextRefresh = time + POLL_INTERVAL_MS;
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
  }, [canRefresh, enabled, listRef, paused]);

  return { enabled, waiting: enabled && waiting, speed, setSpeed, setActiveUrl };
}
