/** 初回のレス表示に必要な内容とレイアウトの静止を監視する。 */
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { Platform } from "react-native";
import type { VirtualizedRenderRange } from "@/functions/thread/virtualizedRenderRange";
import { supportsNativeScrollCorrection } from "./NativeThreadScrollPlaceholder";
import { REMOUNT_LAYOUT_STABILIZATION_MS } from "./StabilizedItemContainer";

type InitialLayout = {
  atStart: boolean;
  revision: number;
  observed: boolean;
  correctionPending: boolean;
};

type ReadLayout = (range: VirtualizedRenderRange) => InitialLayout;
const INITIAL_POLL_MS = 500;
const supportsCommittedStart = Platform.OS === "web" || (Platform.OS === "android" && supportsNativeScrollCorrection);

/** 可視レスの準備を待って初回表示を通知し、その2フレーム後にセルの位置補間を許可する。 */
export function useThreadInitialLoad(initialDataReady: boolean, onLoad: (() => void) | undefined) {
  const loadedRef = useRef(false);
  const contentReadyCacheKeysRef = useRef(new Set<string>());
  const requiredRef = useRef({ range: { start: 0, end: -1 }, keys: new Set<string>() });
  const inputRef = useRef({ initialDataReady, onLoad });
  const readLayoutRef = useRef<ReadLayout | null>(null);
  const firstFrameAtRef = useRef<number | null>(null);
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

  /** 実測の反映時と次フレームのどちらからでも同じ条件で本文・外寸・補正を確認する。 */
  const isReady = useCallback((layout: InitialLayout) => {
    if (!inputRef.current.initialDataReady || !layout.observed || layout.correctionPending) return false;
    for (const key of requiredRef.current.keys) if (!contentReadyCacheKeysRef.current.has(key)) return false;
    return true;
  }, []);

  /** 実測済みの配置を表示し、監視フレームとcommitからの重複通知を防ぐ。 */
  const finish = useCallback(() => {
    if (readyFrameRef.current !== null) cancelAnimationFrame(readyFrameRef.current);
    readyFrameRef.current = null;
    loadedRef.current = true;
    scheduleTransitions();
    inputRef.current.onLoad?.();
  }, [scheduleTransitions]);

  /** 先頭固定のWebと対応Androidでは、最新の実測配置がcommitされた時点でも準備完了を判定する。 */
  const checkCommittedStart = useCallback(() => {
    if (!supportsCommittedStart || loadedRef.current || !readLayoutRef.current) return;
    const { range, keys } = requiredRef.current;
    if (!keys.size || range.start !== 0) return;
    const layout = readLayoutRef.current(range);
    if (layout.atStart && isReady(layout)) finish();
  }, [finish, isReady]);

  /** 可視範囲の本文・外寸と補正の状態を同じフレームで確認する。 */
  const scheduleReadiness = useCallback(() => {
    const readLayout = readLayoutRef.current;
    if (!readLayout || loadedRef.current || readyFrameRef.current !== null) return;
    let observedRevision = readLayout(requiredRef.current.range).revision;
    let stableFrames = 0;

    const check = (timestamp: number) => {
      readyFrameRef.current = null;
      if (loadedRef.current) return;
      firstFrameAtRef.current ??= timestamp;
      const elapsed = timestamp - firstFrameAtRef.current;
      const { range } = requiredRef.current;
      const layout = readLayout(range);
      const remountFloorMayBeActive =
        Platform.OS === "android" && !supportsNativeScrollCorrection && elapsed < REMOUNT_LAYOUT_STABILIZATION_MS;
      // 本文や実測の通知が遅れたら、以降は通知やcommitを起点に静止確認を再開する。
      // 未準備のまま時間だけで初回マスクを解除しない。
      const ready = isReady(layout);
      if (!ready && elapsed >= INITIAL_POLL_MS) return;
      const stable = !remountFloorMayBeActive && layout.revision === observedRevision && ready;
      observedRevision = layout.revision;
      stableFrames = stable ? stableFrames + 1 : 0;
      // 先頭固定のWebと対応Androidでは、可視範囲が実測済みで前フレームから配置が変わらなければ表示できる。
      const requiredFrames = supportsCommittedStart && layout.atStart ? 1 : 2;
      if (stableFrames < requiredFrames) {
        readyFrameRef.current = requestAnimationFrame(check);
        return;
      }
      finish();
    };
    readyFrameRef.current = requestAnimationFrame(check);
  }, [finish, isReady]);

  // 入力データの確定や表示範囲の変更だけで待機条件が揃うこともある。
  useLayoutEffect(() => {
    scheduleReadiness();
  });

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

    return () => {
      if (readyFrameRef.current !== null) cancelAnimationFrame(readyFrameRef.current);
      if (transitionFrameRef.current !== null) cancelAnimationFrame(transitionFrameRef.current);
      readyFrameRef.current = null;
      transitionFrameRef.current = null;
    };
  }, [scheduleTransitions]);

  return {
    begin,
    checkCommittedStart,
    contentReadyCacheKeysRef,
    loadedRef,
    setRequiredRange,
    scheduleReadiness,
    transitionsReady,
    transitionsReadyRef,
  };
}
