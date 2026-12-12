import { useCallback, useEffect, useRef, useState } from "react";
import {
  RESPONSE_END_OFFSET_TOLERANCE,
  type ResponseEndNavigationOwner,
} from "@/functions/thread/responseEndNavigation";
import {
  ENDPOINT_JUMP_RENDER_FINAL_PHASE,
  retargetEndpointJumpRender,
} from "@/functions/thread/virtualizedRenderRange";

export type EndpointJumpRenderState = Readonly<{
  phase: number;
  targetOffset: number;
}>;

/** 投稿後と利用者が明示した端点移動を、可視本文優先の対象として識別する。 */
export function isExplicitEndpointJumpOwner(owner: ResponseEndNavigationOwner) {
  return owner === "posted-response" || owner === "latest-jump" || owner === "scrollbar";
}

/**
 * 端点到達まで先読みを絞り、到達後は通常範囲へフレーム単位で展開する。
 *
 * @param onBegin 新しいジャンプ世代の開始時に古い保持セルを破棄する処理。
 * @returns 描画状態、同期参照、および開始・中止・展開操作。
 */
export function useEndpointJumpRender(onBegin: () => void) {
  const stateRef = useRef<EndpointJumpRenderState | null>(null);
  const expansionFrameRef = useRef<number | null>(null);
  const [state, setState] = useState<EndpointJumpRenderState | null>(null);

  /** 進行中の展開を中止し、通常描画へ戻す。 */
  const cancel = useCallback(() => {
    if (expansionFrameRef.current !== null) {
      cancelAnimationFrame(expansionFrameRef.current);
      expansionFrameRef.current = null;
    }
    stateRef.current = null;
    setState(null);
  }, []);

  /** 移動先だけを先読みなしで描く新しいジャンプ世代を開始する。 */
  const begin = useCallback(
    (targetOffset: number) => {
      const normalizedTargetOffset = Math.max(0, targetOffset);
      const current = stateRef.current;
      if (
        expansionFrameRef.current === null &&
        current?.phase === 0 &&
        Math.abs(current.targetOffset - normalizedTargetOffset) < RESPONSE_END_OFFSET_TOLERANCE
      ) {
        return;
      }
      if (expansionFrameRef.current !== null) cancelAnimationFrame(expansionFrameRef.current);
      expansionFrameRef.current = null;
      const next = { phase: 0, targetOffset: normalizedTargetOffset } satisfies EndpointJumpRenderState;
      stateRef.current = next;
      setState(next);
      onBegin();
    },
    [onBegin],
  );

  /** 高さ確定による端点座標の変化では、進行中の先読み展開を先頭からやり直さない。 */
  const retarget = useCallback(
    (targetOffset: number) => {
      const current = stateRef.current;
      const next = retargetEndpointJumpRender(current, targetOffset);
      if (next === current) return;
      if (!current) onBegin();
      stateRef.current = next;
      setState(next);
    },
    [onBegin],
  );

  /** native到達後、通常の先読み距離へ段階的に戻す。 */
  const scheduleExpansion = useCallback(() => {
    if (expansionFrameRef.current !== null || !stateRef.current) return;
    const advance = () => {
      expansionFrameRef.current = null;
      const current = stateRef.current;
      if (!current) return;
      if (current.phase >= ENDPOINT_JUMP_RENDER_FINAL_PHASE) {
        // settled後も最新座標の高さ確定が続くため、通常距離まで展開済みの状態を要求終了まで保持する。
        return;
      }
      const next = { ...current, phase: current.phase + 1 } satisfies EndpointJumpRenderState;
      stateRef.current = next;
      setState(next);
      expansionFrameRef.current = requestAnimationFrame(advance);
    };
    expansionFrameRef.current = requestAnimationFrame(advance);
  }, []);

  useEffect(
    () => () => {
      if (expansionFrameRef.current !== null) cancelAnimationFrame(expansionFrameRef.current);
      expansionFrameRef.current = null;
      stateRef.current = null;
    },
    [],
  );

  return { begin, cancel, retarget, scheduleExpansion, state, stateRef } as const;
}
