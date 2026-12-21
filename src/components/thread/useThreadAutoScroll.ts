import { type RefObject, useEffect, useEffectEvent, useState } from "react";
import { AppState, PixelRatio, Platform } from "react-native";
import type { ThreadVirtualizedListHandle } from "./ThreadVirtualizedList.types";

const POLL_INTERVAL_MS = 15_000;
const END_CHECK_INTERVAL_MS = 250;
const START_FRAME_MS = 1000 / 60;
const STANDARD_SPEED = 120;
const END_TOLERANCE = 0.75;

type Options = {
  url: string;
  listRef: RefObject<ThreadVirtualizedListHandle | null>;
  speed: number;
  treeMode: boolean;
  available: boolean;
  paused: boolean;
  canRefresh: boolean;
  refresh: () => Promise<void>;
};

/** 表示中のスレッドを一定速度で進め、末尾では位置を保って新着を確認する。 */
export function useThreadAutoScroll({
  url,
  listRef,
  speed,
  treeMode,
  available,
  paused,
  canRefresh,
  refresh,
}: Options) {
  const [activeUrl, setActiveUrl] = useState<string | null>(null);
  const [waiting, setWaiting] = useState(false);
  const enabled = available && activeUrl === url;
  const readTreeMode = useEffectEvent(() => treeMode);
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
    // WebのScrollViewは高DPIでもCSSピクセル単位に丸めるため、端数を送ると速度がずれる。
    const density = Platform.OS === "web" ? 1 : PixelRatio.get();
    let pendingPixels = 0;
    let interval = 0;
    let frameDuration = 0;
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
      frame = timer = previousTime = null;
      pendingPixels = 0;
      interval = frameDuration = 0;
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
        if (list.advanceNativeAutoScroll?.(readSpeed(), time, position.offset, position.endOffset)) {
          // 配置待ちや末尾でJSに戻るときは、その時点での実位置から再開する。
          previousTime = null;
          pendingPixels = interval = frameDuration = 0;
          targetOffset = position.offset;
          scrollingList = list;
          frame = requestAnimationFrame(advance);
          return;
        }
        // 高密度画面では1dp未満でも進める。丸め誤差を次のフレームへ持ち越し、平均速度を保つ。
        let pixels = 0;
        if (previousTime !== null) {
          const elapsed = Math.max(0, Math.min(time - previousTime, 50));
          if (Platform.OS === "android" && interval > 0) {
            // 長短が交互に続く揺れを2段の指数移動平均で抑える。
            interval += (elapsed - interval) / 3;
            frameDuration += (interval - frameDuration) / 3;
          } else if (Platform.OS === "android" && frameDuration === 0 && elapsed > START_FRAME_MS * 1.5) {
            // 初回の遅れは1フレーム分だけ進め、平滑化の初期値には次の実測を使う。
            frameDuration = START_FRAME_MS;
          } else {
            interval = frameDuration = elapsed;
          }
          const speed = readSpeed();
          const step = (frameDuration * speed * density) / 1000;
          pendingPixels += step;
          // 端数が半ピクセル付近を往復しても、移動幅が1pxずつ増減しないようにする。
          const nearest = Math.round(step);
          pixels =
            Platform.OS === "android" &&
            speed > STANDARD_SPEED &&
            nearest >= 2 &&
            Math.abs(pendingPixels - nearest) < 0.75
              ? nearest
              : Math.round(pendingPixels);
        }
        previousTime = time;
        if (pixels > 0) {
          pendingPixels -= pixels;
          // 遅れて届いた過去の座標を次の起点にすると逆走する。表示順が変わったら新しい位置から送り直す。
          const currentTreeMode = readTreeMode();
          const continuing = scrollingList === list && targetTreeMode === currentTreeMode;
          const origin = continuing ? Math.max(position.offset, targetOffset) : position.offset;
          targetOffset = Math.min(position.endOffset, origin + pixels / density);
          targetTreeMode = currentTreeMode;
          list.scrollToOffset({ offset: targetOffset, continuous: true, source: "autoScroll" });
          scrollingList = list;
        }
        frame = requestAnimationFrame(advance);
        return;
      }

      previousTime = null;
      pendingPixels = 0;
      interval = frameDuration = 0;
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

  return { enabled, waiting: enabled && waiting, setActiveUrl };
}
