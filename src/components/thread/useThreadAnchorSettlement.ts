/** スレッド一覧のアンカー要求を、ネイティブの実座標で到達確認する。 */
import { type RefObject, useCallback, useLayoutEffect, useRef } from "react";
import {
  advanceScrollAnchorSettlement,
  consumeScrollAnchorSettlementCheckBudget,
  createScrollAnchorSettlementState,
  type ScrollAnchorSettlementObservation,
  type ScrollAnchorSettlementState,
} from "@/functions/thread/scrollAnchorSettlement";
import type { ThreadVirtualizedListAnchorRequest, ThreadVirtualizedListProps } from "./ThreadVirtualizedList.types";

const ANCHOR_SETTLEMENT_MAX_CHECKS = 24;
const ANCHOR_SETTLEMENT_STABLE_FRAMES = 3;

type AnchorSettlementOptions = Pick<ThreadVirtualizedListProps<unknown>, "onAnchorInterrupted" | "onAnchorSettled"> & {
  anchorRequestRef: RefObject<ThreadVirtualizedListAnchorRequest | null | undefined>;
  observe: (request: ThreadVirtualizedListAnchorRequest) => {
    targetOffset: number;
    observation: ScrollAnchorSettlementObservation;
  };
  applyOffset: (offset: number) => void;
};

type AnchorSettlementRuntime = {
  notified: boolean;
  remainingChecks: number;
  requestId: number;
  settled: boolean;
  state: ScrollAnchorSettlementState;
  userSuspended: boolean;
};

/**
 * アンカーごとの到達判定、フレーム予約、完了と中断の通知を管理する。
 * @param options commit済みの要求、一覧の実測読み取りと移動命令、通知先。
 * @returns 到達確認の開始・無効化・中断に使う操作。
 */
export function useThreadAnchorSettlement({
  anchorRequestRef,
  applyOffset,
  observe,
  onAnchorInterrupted,
  onAnchorSettled,
}: AnchorSettlementOptions) {
  const anchorSettlementFrameRef = useRef<number | null>(null);
  const anchorSettlementRuntimeRef = useRef<AnchorSettlementRuntime | null>(null);
  const onAnchorInterruptedRef = useRef(onAnchorInterrupted);
  const onAnchorSettledRef = useRef(onAnchorSettled);
  useLayoutEffect(() => {
    onAnchorInterruptedRef.current = onAnchorInterrupted;
    onAnchorSettledRef.current = onAnchorSettled;
  }, [onAnchorInterrupted, onAnchorSettled]);

  /** 予約中の確認を取り消して、次のレイアウト通知から予約できる状態に戻す。 */
  const cancelAnchorSettlementFrame = useCallback(() => {
    if (anchorSettlementFrameRef.current !== null) cancelAnimationFrame(anchorSettlementFrameRef.current);
    anchorSettlementFrameRef.current = null;
  }, []);

  /**
   * 要求が変わった場合は確認回数と通知状態を初期化する。
   * @param request 現在のアンカー要求。
   * @returns この要求が所有する到達確認状態。
   */
  const getAnchorSettlementRuntime = useCallback((request: ThreadVirtualizedListAnchorRequest) => {
    const current = anchorSettlementRuntimeRef.current;
    if (current?.requestId === request.id) return current;
    const next: AnchorSettlementRuntime = {
      notified: false,
      remainingChecks: ANCHOR_SETTLEMENT_MAX_CHECKS,
      requestId: request.id,
      settled: false,
      state: createScrollAnchorSettlementState(),
      userSuspended: false,
    };
    anchorSettlementRuntimeRef.current = next;
    return next;
  }, []);

  /**
   * 最新モデルとnative実座標を比較し、必要な場合だけ保存アンカーを再適用する。
   * @returns 次フレームでも到達確認を進めるか。
   */
  const checkAnchorSettlement = useCallback(() => {
    const request = anchorRequestRef.current;
    if (!request) return false;
    const runtime = getAnchorSettlementRuntime(request);
    if (runtime.userSuspended || runtime.settled) return false;

    const { targetOffset, observation } = observe(request);
    const result = advanceScrollAnchorSettlement(runtime.state, observation, ANCHOR_SETTLEMENT_STABLE_FRAMES);
    runtime.state = result.state;
    runtime.remainingChecks = consumeScrollAnchorSettlementCheckBudget(runtime.remainingChecks, result);

    if (!observation.targetLayoutReady) return false;

    if (result.shouldApply) {
      applyOffset(targetOffset);
    }
    if (result.complete && request.canSettle) {
      runtime.settled = true;
      if (!runtime.notified) {
        runtime.notified = true;
        onAnchorSettledRef.current?.(request.id);
      }
      return false;
    }
    if (runtime.remainingChecks <= 0) {
      if (request.canExpire) {
        runtime.userSuspended = true;
        onAnchorInterruptedRef.current?.(request.id, "budget");
      }
      return false;
    }
    return observation.viewportReady && !observation.correctionPending;
  }, [anchorRequestRef, applyOffset, getAnchorSettlementRuntime, observe]);

  /** アンカー到達確認を同時に1本だけ予約する。 */
  const scheduleAnchorSettlement = useCallback(() => {
    if (anchorSettlementFrameRef.current !== null || !anchorRequestRef.current) return;
    const check = () => {
      anchorSettlementFrameRef.current = null;
      if (checkAnchorSettlement()) anchorSettlementFrameRef.current = requestAnimationFrame(check);
    };
    anchorSettlementFrameRef.current = requestAnimationFrame(check);
  }, [anchorRequestRef, checkAnchorSettlement]);

  /** モデル・viewport・セル高の変化後に、同じ要求を最新座標で検証し直す。 */
  const invalidateAnchorSettlement = useCallback(() => {
    const request = anchorRequestRef.current;
    if (!request) {
      cancelAnchorSettlementFrame();
      anchorSettlementRuntimeRef.current = null;
      return;
    }
    const runtime = getAnchorSettlementRuntime(request);
    runtime.remainingChecks = ANCHOR_SETTLEMENT_MAX_CHECKS;
    runtime.settled = false;
    runtime.state = createScrollAnchorSettlementState();
    scheduleAnchorSettlement();
  }, [anchorRequestRef, cancelAnchorSettlementFrame, getAnchorSettlementRuntime, scheduleAnchorSettlement]);

  /** 利用者操作に追従を譲り、中断を一度だけ通知する。 */
  const suspendAnchorOnUserScroll = useCallback(() => {
    const request = anchorRequestRef.current;
    if (!request?.suspendOnUserScroll) return;
    const runtime = getAnchorSettlementRuntime(request);
    if (runtime.userSuspended) return;
    runtime.userSuspended = true;
    cancelAnchorSettlementFrame();
    onAnchorInterruptedRef.current?.(request.id, "user");
  }, [anchorRequestRef, cancelAnchorSettlementFrame, getAnchorSettlementRuntime]);

  /** 呼び出し元が管理している要求を、重複通知を発行せずに中断する。 */
  const interruptAnchorRequest = useCallback(() => {
    const request = anchorRequestRef.current;
    if (!request) return;
    getAnchorSettlementRuntime(request).userSuspended = true;
    cancelAnchorSettlementFrame();
  }, [anchorRequestRef, cancelAnchorSettlementFrame, getAnchorSettlementRuntime]);

  return {
    cancelAnchorSettlementFrame,
    checkAnchorSettlement,
    interruptAnchorRequest,
    invalidateAnchorSettlement,
    scheduleAnchorSettlement,
    suspendAnchorOnUserScroll,
  };
}
