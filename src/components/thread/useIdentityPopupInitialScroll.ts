/** 初回描画範囲に含めたタップ元を、可変高セルの計測後に先頭へ合わせる。 */
import { useCallback, useEffect, useRef } from "react";
import type { FlatList } from "react-native";
import type { typeParseDat } from "@/functions/dat/parseDat";

/** 対象レスの先頭を実測高に合わせる。利用者のドラッグ後は自動移動を止める。 */
export function useIdentityPopupInitialScroll(initialIndex: number) {
  const listRef = useRef<FlatList<typeParseDat>>(null);
  const pendingRef = useRef<number | null>(initialIndex > 0 ? initialIndex : null);
  const interruptedRef = useRef(false);
  const contentHeightRef = useRef(0);
  const targetMeasuredRef = useRef(initialIndex === 0);
  const frameRef = useRef<number | null>(null);

  /** 計測済みなら正確な位置へ移動し、未計測なら失敗ハンドラーへ委ねる。 */
  const align = useCallback(() => {
    if (pendingRef.current === null || !targetMeasuredRef.current || !listRef.current) return;
    pendingRef.current = null;
    listRef.current.scrollToIndex({ index: initialIndex, animated: false, viewPosition: 0 });
  }, [initialIndex]);

  /** FlatList自身のセル計測が完了した次のフレームで、対象位置を再確認する。 */
  const scheduleAlign = useCallback(() => {
    if (pendingRef.current === null || frameRef.current !== null) return;
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = null;
      align();
    });
  }, [align]);

  /** タップ元自身の実測を確認してから移動を予約し、後続セルの平均値を使わせない。 */
  const onTargetLayout = useCallback(() => {
    targetMeasuredRef.current = true;
    scheduleAlign();
  }, [scheduleAlign]);

  /** 初回描画中のセルを待ち、平均高による移動と実測移動の往復を起こさない。 */
  const onScrollToIndexFailed = useCallback(() => {
    if (!interruptedRef.current && initialIndex > 0) pendingRef.current = initialIndex;
  }, [initialIndex]);

  /** 先行行の画像などで全高が変わったときだけ、実測済みの位置を引き直す。 */
  const onContentSizeChange = useCallback(
    (_width: number, height: number) => {
      if (interruptedRef.current || initialIndex === 0 || !(height > 0) || height === contentHeightRef.current) return;
      contentHeightRef.current = height;
      pendingRef.current = initialIndex;
      scheduleAlign();
    },
    [initialIndex, scheduleAlign],
  );

  /** 初回位置合わせより利用者のスクロールを優先する。 */
  const cancel = useCallback(() => {
    interruptedRef.current = true;
    pendingRef.current = null;
  }, []);
  useEffect(
    () => () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    },
    [],
  );
  return { listRef, scheduleAlign, onContentSizeChange, onTargetLayout, onScrollToIndexFailed, cancel };
}
