/** 初回のレス表示に必要な内容とレイアウトの静止を監視する。 */
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { Platform } from "react-native";
import type { VirtualizedRenderRange } from "@/functions/thread/virtualizedRenderRange";
import { supportsNativeScrollCorrection } from "./NativeThreadScrollPlaceholder";
import { REMOUNT_LAYOUT_STABILIZATION_MS } from "./StabilizedItemContainer";

type ReadLayout = (range: VirtualizedRenderRange) => {
  revision: number;
  observed: boolean;
  correctionPending: boolean;
};

/** 可視レスの準備を待って初回表示を通知し、その2フレーム後にセルの位置補間を許可する。 */
export function useThreadInitialLoad(initialDataReady: boolean, onLoad: (() => void) | undefined) {
  const loadedRef = useRef(false);
  const contentReadyCacheKeysRef = useRef(new Set<string>());
  const requiredRef = useRef({ range: { start: 0, end: -1 }, keys: new Set<string>() });
  const inputRef = useRef({ initialDataReady, onLoad });
  const readLayoutRef = useRef<ReadLayout | null>(null);
  const readyFrameRef = useRef<number | null>(null);
  const transitionFrameRef = useRef<number | null>(null);
  const transitionsReadyRef = useRef(false);
  const [transitionsReady, setTransitionsReady] = useState(false);

  useLayoutEffect(() => {
    inputRef.current = { initialDataReady, onLoad };
  }, [initialDataReady, onLoad]);

  /** 初回に表示する範囲をlayout commit時のモデルから登録する。 */
  const setRequiredRange = useCallback(
    (range: VirtualizedRenderRange, getCacheKey: (index: number) => string | undefined) => {
      if (loadedRef.current) return;
      const keys = new Set<string>();
      for (let index = range.start; index <= range.end; index += 1) {
        const key = getCacheKey(index);
        if (key !== undefined) keys.add(key);
      }
      requiredRef.current = { range, keys };
    },
    [],
  );

  /** 初回通知直後の位置変更がセルの補間で遅れないよう、補間の再開を次の描画以降に送る。 */
  const scheduleTransitions = useCallback(() => {
    if (transitionsReadyRef.current || transitionFrameRef.current !== null) return;
    transitionFrameRef.current = requestAnimationFrame(() => {
      transitionFrameRef.current = requestAnimationFrame(() => {
        transitionFrameRef.current = null;
        transitionsReadyRef.current = true;
        setTransitionsReady(true);
      });
    });
  }, []);

  /** 可視範囲の本文・外寸と補正の状態を同じフレームで確認する。 */
  const scheduleReadiness = useCallback(() => {
    const readLayout = readLayoutRef.current;
    if (!readLayout || loadedRef.current || readyFrameRef.current !== null) return;
    let observedRevision = readLayout(requiredRef.current.range).revision;
    let stableFrames = 0;
    let startedAt: number | null = null;
    const check = (timestamp: number) => {
      readyFrameRef.current = null;
      startedAt ??= timestamp;
      const { range, keys } = requiredRef.current;
      const { revision, observed, correctionPending } = readLayout(range);
      const contentReady = [...keys].every((key) => contentReadyCacheKeysRef.current.has(key));
      const remountFloorMayBeActive =
        Platform.OS === "android" &&
        !supportsNativeScrollCorrection &&
        timestamp - startedAt < REMOUNT_LAYOUT_STABILIZATION_MS;
      const stable =
        inputRef.current.initialDataReady &&
        contentReady &&
        observed &&
        !correctionPending &&
        !remountFloorMayBeActive &&
        revision === observedRevision;
      observedRevision = revision;
      stableFrames = stable ? stableFrames + 1 : 0;
      if (stableFrames < 2) {
        readyFrameRef.current = requestAnimationFrame(check);
        return;
      }
      loadedRef.current = true;
      scheduleTransitions();
      inputRef.current.onLoad?.();
    };
    readyFrameRef.current = requestAnimationFrame(check);
  }, [scheduleTransitions]);

  /** 初回の位置をScrollViewへ指示した後に、表示完了の監視を開始する。 */
  const begin = useCallback(
    (readLayout: ReadLayout) => {
      readLayoutRef.current = readLayout;
      scheduleReadiness();
    },
    [scheduleReadiness],
  );

  useLayoutEffect(() => {
    // 開発時にeffectだけ再作成された場合も、開始済みの監視を継続する。
    if (loadedRef.current) scheduleTransitions();
    else scheduleReadiness();
    return () => {
      if (readyFrameRef.current !== null) cancelAnimationFrame(readyFrameRef.current);
      if (transitionFrameRef.current !== null) cancelAnimationFrame(transitionFrameRef.current);
      readyFrameRef.current = null;
      transitionFrameRef.current = null;
    };
  }, [scheduleReadiness, scheduleTransitions]);

  return { begin, contentReadyCacheKeysRef, loadedRef, setRequiredRange, transitionsReady, transitionsReadyRef };
}
