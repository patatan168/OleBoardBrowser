/** 配置を確認した本文へ移動し、実移動の完了と次の準備を分離する。 */
import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef } from "react";
import type { ScrollView } from "react-native";
import { type AnimatedRef, type SharedValue, scrollTo, useSharedValue } from "react-native-reanimated";
import { scheduleOnRN, scheduleOnUI } from "react-native-worklets";
import type { LaidOutCoverageSource } from "@/components/thread/usePrioritizedMountRanges";
import type { createBoardMeasurementBatch } from "@/functions/board/boardMeasurementBatch";
import {
  type BoardVirtualizedLayout,
  getBoardVirtualizedRange,
  HOME_SCROLL_RESERVE_VIEWPORTS,
} from "@/functions/board/boardVirtualizedList";
import { isThreadLayoutTraceEnabled, traceThreadLayout } from "@/functions/thread/threadLayoutTrace";

type Pending = { logicalOffset: number; modelId: number; sequence: number; ended: boolean };
type Runtime = { layout: BoardVirtualizedLayout; viewportHeight: number; renderModelId: number };
type Options = {
  liveLayoutRef: RefObject<Runtime>;
  correctionDebtRef: RefObject<number>;
  physicalScrollOffsetRef: RefObject<number>;
  updateScrollOffsetRef: RefObject<((offset: number, timestamp: number) => void) | null>;
  measurementBatchRef: RefObject<ReturnType<typeof createBoardMeasurementBatch> | null>;
  coverageSource: LaidOutCoverageSource;
  scrollRef: AnimatedRef<React.ComponentRef<typeof ScrollView>>;
  onReleased: () => void;
  atomicScroll?: boolean;
  directScrollWhenSettled?: boolean;
  stageOffset?: (offset: number) => void;
  cancelStage?: () => void;
  nativeScrollOffset?: SharedValue<number>;
  onRequested: (sequence: number) => void;
  busyRef: RefObject<boolean>;
  originRangeRef: RefObject<{ start: number; end: number } | null>;
};

/**
 * Androidは移動先の配置と高さを確認して命令を渡し、実移動完了を待たず次の本文を準備する。
 * 旧native・Webでは配置通知と高さ確定を確認してから移動する。
 * @param options 確定済み配置、実測更新、スクロールと準備終了時の描画更新。
 * @returns UI側の要求関数、準備中フラグ、旧表示を保持する区間。
 */
export function usePreparedHomeScrollbar({
  liveLayoutRef,
  correctionDebtRef,
  physicalScrollOffsetRef,
  updateScrollOffsetRef,
  measurementBatchRef,
  coverageSource,
  scrollRef,
  onReleased,
  atomicScroll = false,
  directScrollWhenSettled = false,
  stageOffset,
  cancelStage,
  nativeScrollOffset,
  onRequested,
  busyRef,
  originRangeRef,
}: Options) {
  const pendingRef = useRef<Pending | null>(null);
  const scheduledSequenceRef = useRef(-1);
  const activeRef = useRef(true);
  const nativePreparing = useSharedValue(false);
  const nativePreparationWindow = useSharedValue(false);
  const nativeSequence = useSharedValue(0);
  const nativeLastRequestTime = useSharedValue(0);
  const nativeLatestOffset = useSharedValue(0);
  const nativeLatestEnded = useSharedValue(false);
  const awaitingOffset = useSharedValue<number | null>(null);
  const awaitingLogical = useSharedValue(0);
  const awaitingSequence = useSharedValue(0);
  const awaitingCanAcknowledge = useSharedValue(false);
  const nativeStagePending = useSharedValue(false);
  const stageRef = useRef(stageOffset);
  const cancelStageRef = useRef(cancelStage);
  const prepareRef = useRef<((offset: number, sequence: number, timestamp: number, ended: boolean) => void) | null>(
    null,
  );
  const releasedRef = useRef(onReleased);
  const requestedRef = useRef(onRequested);
  useLayoutEffect(() => {
    releasedRef.current = onReleased;
    requestedRef.current = onRequested;
    stageRef.current = stageOffset;
    cancelStageRef.current = cancelStage;
  });

  /** UIが移動を発行した要求だけ確定し、操作終了時に通常の先読みに戻す。 */
  const completePreparation = useCallback(
    (sequence: number, offset: number, ended: boolean) => {
      const pending = pendingRef.current;
      if (!activeRef.current || !pending || pending.sequence !== sequence) return;
      physicalScrollOffsetRef.current = offset;
      pendingRef.current = null;
      if (!ended) return;
      busyRef.current = false;
      originRangeRef.current = null;
      releasedRef.current();
    },
    [busyRef, originRangeRef, physicalScrollOffsetRef],
  );
  /** 同時に1件だけ準備し、処理中に進んだ指位置は次の要求へまとめる。 */
  const continuePreparation = useCallback((offset: number, sequence: number, timestamp: number, ended: boolean) => {
    prepareRef.current?.(offset, sequence, timestamp, ended);
  }, []);
  /** 実際の移動が終わった要求だけを解除し、次の指位置を準備する。 */
  const finishOnUI = useCallback(
    (offset: number, logical: number, sequence: number, forceMore = false) => {
      "worklet";
      if (nativeSequence.get() !== sequence) return;
      const latest = nativeLatestOffset.get();
      if (atomicScroll) {
        // 中間位置の到達は次の指位置を止めない。終了位置の到達だけ通常描画へ戻す。
        if (nativePreparationWindow.get() || !nativeLatestEnded.get() || Math.abs(latest - logical) > 0.5) return;
        nativePreparing.set(false);
        scheduleOnRN(completePreparation, sequence, offset, true);
        return;
      }
      const more = forceMore || Math.abs(latest - logical) > 0.5;
      nativePreparing.set(more);
      scheduleOnRN(completePreparation, sequence, offset, !more && nativeLatestEnded.get());
      if (!more) return;
      nativeSequence.set(sequence + 1);
      scheduleOnRN(continuePreparation, latest, sequence + 1, nativeLastRequestTime.get(), nativeLatestEnded.get());
    },
    [
      completePreparation,
      atomicScroll,
      continuePreparation,
      nativeLastRequestTime,
      nativeLatestEnded,
      nativeLatestOffset,
      nativePreparing,
      nativeSequence,
      nativePreparationWindow,
    ],
  );
  /** Fabric描画前の移動がScrollViewへ届いた時だけ次の準備を解放する。 */
  const acknowledgeNativeScroll = useCallback(
    (offset: number) => {
      "worklet";
      const expected = awaitingOffset.get();
      if (!awaitingCanAcknowledge.get() || expected === null || Math.abs(expected - offset) > 1) return;
      const sequence = awaitingSequence.get();
      const logical = awaitingLogical.get();
      nativeStagePending.set(false);
      if (
        atomicScroll &&
        (nativePreparationWindow.get() ||
          !nativeLatestEnded.get() ||
          nativeSequence.get() !== sequence ||
          Math.abs(nativeLatestOffset.get() - logical) > 0.5)
      )
        return;
      awaitingOffset.set(null);
      finishOnUI(offset, logical, sequence);
    },
    [
      atomicScroll,
      awaitingCanAcknowledge,
      awaitingLogical,
      awaitingOffset,
      awaitingSequence,
      finishOnUI,
      nativeLatestEnded,
      nativeLatestOffset,
      nativePreparationWindow,
      nativeSequence,
      nativeStagePending,
    ],
  );
  /** 同じ物理位置への命令でも、配置commit後に完了を確認する。 */
  const confirmCurrentOffset = useCallback(() => {
    "worklet";
    if (nativeScrollOffset) acknowledgeNativeScroll(nativeScrollOffset.get());
  }, [acknowledgeNativeScroll, nativeScrollOffset]);
  /** 配置付き命令を発行したら、実scroll通知を待たず次の指位置の本文を準備する。 */
  const confirmAfterCommit = useCallback(
    (sequence: number) => {
      "worklet";
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          if (nativeSequence.get() !== sequence) return;
          awaitingCanAcknowledge.set(true);
          confirmCurrentOffset();
        }),
      );
    },
    [awaitingCanAcknowledge, confirmCurrentOffset, nativeSequence],
  );
  const advancePreparedWindow = useCallback(
    (logical: number, sequence: number, maximum: number) => {
      "worklet";
      if (nativeSequence.get() !== sequence) return;
      const latest = Math.min(maximum, Math.max(0, nativeLatestOffset.get()));
      nativeLatestOffset.set(latest);
      if (Math.abs(latest - logical) <= 0.5) {
        nativePreparationWindow.set(false);
        confirmAfterCommit(sequence);
        return;
      }
      nativeSequence.set(sequence + 1);
      scheduleOnRN(continuePreparation, latest, sequence + 1, nativeLastRequestTime.get(), nativeLatestEnded.get());
    },
    [
      confirmAfterCommit,
      continuePreparation,
      nativeLastRequestTime,
      nativeLatestEnded,
      nativeLatestOffset,
      nativePreparationWindow,
      nativeSequence,
    ],
  );
  const stageOnRN = useCallback(
    (offset: number, sequence: number) => {
      if (!activeRef.current || pendingRef.current?.sequence !== sequence) return;
      stageRef.current?.(offset);
      scheduleOnUI(
        advancePreparedWindow,
        pendingRef.current.logicalOffset,
        sequence,
        Math.max(0, liveLayoutRef.current.layout.totalHeight - liveLayoutRef.current.viewportHeight),
      );
    },
    [advancePreparedWindow, liveLayoutRef],
  );
  /** 配置済み位置が指の進行方向内なら進み、逆方向・指を越えた旧位置は捨てる。 */
  const applyPreparedOffset = useCallback(
    (
      offset: number,
      logical: number,
      displayed: number,
      sequence: number,
      previousPhysical: number,
      maximum: number,
      settled: boolean,
    ) => {
      "worklet";
      if (nativeSequence.get() !== sequence) return;
      const delta = logical - displayed;
      const latestDelta = nativeLatestOffset.get() - displayed;
      const compatible = delta * latestDelta >= 0 && Math.abs(delta) <= Math.abs(latestDelta) + 0.5;
      if (!compatible) {
        if (atomicScroll) advancePreparedWindow(logical, sequence, maximum);
        else finishOnUI(previousPhysical, logical, sequence, true);
        return;
      }
      if (atomicScroll) {
        awaitingOffset.set(offset);
        awaitingLogical.set(logical);
        awaitingSequence.set(sequence);
        // 異なる実位置への到達通知は、そのnative命令の適用を直接証明する。
        // 同じ位置の命令だけ、scroll通知がなくても配置後に完了を照合する。
        awaitingCanAcknowledge.set(nativeScrollOffset !== undefined && Math.abs(nativeScrollOffset.get() - offset) > 1);
        // 行の実配置と原点が確定済みなら、同じ配置をもう一度Reactへ渡す必要はない。
        // 未反映のnative補正がある間は、後から旧命令で巻き戻らないよう従来のcommit経路を使う。
        if (directScrollWhenSettled && settled && !nativeStagePending.get()) {
          scrollTo(scrollRef, 0, offset, false);
          advancePreparedWindow(logical, sequence, maximum);
          return;
        }
        nativeStagePending.set(true);
        scheduleOnRN(stageOnRN, offset, sequence);
        return;
      }
      scrollTo(scrollRef, 0, offset, false);
      finishOnUI(offset, logical, sequence);
    },
    [
      atomicScroll,
      directScrollWhenSettled,
      advancePreparedWindow,
      awaitingCanAcknowledge,
      awaitingLogical,
      awaitingOffset,
      awaitingSequence,
      finishOnUI,
      nativeLatestOffset,
      nativeSequence,
      nativeScrollOffset,
      nativeStagePending,
      scrollRef,
      stageOnRN,
    ],
  );
  /** 並び変更と破棄後には、既にUIへ渡した旧世代の移動命令も失効させる。 */
  const invalidatePreparedOffset = useCallback(() => {
    "worklet";
    awaitingOffset.set(null);
    awaitingCanAcknowledge.set(false);
    nativeSequence.set(nativeSequence.get() + 1);
    nativePreparing.set(false);
    nativePreparationWindow.set(false);
  }, [awaitingCanAcknowledge, awaitingOffset, nativePreparationWindow, nativePreparing, nativeSequence]);

  /** 旧世代・未確定の高さ・不足した可視帯を除外し、実配置後だけUIへ移動を予約する。 */
  const tryApply = useCallback(() => {
    const pending = pendingRef.current;
    if (!activeRef.current || !pending) return;
    const live = liveLayoutRef.current;
    if (isThreadLayoutTraceEnabled()) {
      const visible = getBoardVirtualizedRange(live.layout, pending.logicalOffset, live.viewportHeight, 0);
      traceThreadLayout("home-prepare-check", {
        sequence: pending.sequence,
        pendingHeight: measurementBatchRef.current?.hasPending() ?? false,
        ready: coverageSource.getSnapshot().some(({ start, end }) => start <= visible.start && end >= visible.end - 1),
        correctionDebt: correctionDebtRef.current,
        offset: pending.logicalOffset,
        atomicScroll,
      });
    }
    if (pending.modelId !== live.renderModelId) {
      cancelStageRef.current?.();
      pendingRef.current = null;
      busyRef.current = false;
      originRangeRef.current = null;
      scheduleOnUI(invalidatePreparedOffset);
      updateScrollOffsetRef.current?.(physicalScrollOffsetRef.current, performance.now());
      releasedRef.current();
      return;
    }
    if (measurementBatchRef.current?.hasPending() || live.viewportHeight <= 0) return;
    const bounded = Math.min(
      Math.max(0, live.layout.totalHeight - live.viewportHeight),
      Math.max(0, pending.logicalOffset),
    );
    if (atomicScroll && Math.abs(bounded - pending.logicalOffset) > 0.001) {
      pending.logicalOffset = bounded;
      updateScrollOffsetRef.current?.(bounded - correctionDebtRef.current, performance.now());
      requestedRef.current(pending.sequence);
      return;
    }
    const visible = getBoardVirtualizedRange(live.layout, pending.logicalOffset, live.viewportHeight, 0);
    if (!coverageSource.getSnapshot().some(({ start, end }) => start <= visible.start && end >= visible.end - 1))
      return;
    const debt = correctionDebtRef.current;
    // 対応Androidは配置と同じcommitで補正を解除し、指が指定した論理位置へ移す。
    const appliedDebt = atomicScroll ? 0 : debt;
    const maximum = Math.max(0, live.layout.totalHeight - appliedDebt - live.viewportHeight);
    const offset = Math.min(maximum, Math.max(0, pending.logicalOffset - appliedDebt));
    if (scheduledSequenceRef.current === pending.sequence) return;
    scheduledSequenceRef.current = pending.sequence;
    scheduleOnUI(
      applyPreparedOffset,
      offset,
      pending.logicalOffset,
      physicalScrollOffsetRef.current + debt,
      pending.sequence,
      physicalScrollOffsetRef.current,
      maximum,
      Math.abs(debt) < 0.001,
    );
  }, [
    applyPreparedOffset,
    atomicScroll,
    busyRef,
    correctionDebtRef,
    coverageSource,
    invalidatePreparedOffset,
    liveLayoutRef,
    measurementBatchRef,
    originRangeRef,
    physicalScrollOffsetRef,
    updateScrollOffsetRef,
  ]);
  useLayoutEffect(() => {
    tryApply();
  });
  useEffect(() => coverageSource.subscribe(tryApply), [coverageSource, tryApply]);
  useEffect(() => {
    activeRef.current = true;
    return () => {
      activeRef.current = false;
      pendingRef.current = null;
      busyRef.current = false;
      scheduleOnUI(invalidatePreparedOffset);
    };
  }, [busyRef, invalidatePreparedOffset]);

  /** 現在の本文を保持したまま移動先を優先描画し、同じ要求窓でも配置完了を照合する。 */
  const prepare = useCallback(
    (logicalOffset: number, sequence: number, timestamp: number, ended: boolean) => {
      if (!activeRef.current) return;
      traceThreadLayout("home-prepare-start", { sequence, offset: logicalOffset, ended });
      const live = liveLayoutRef.current;
      if (atomicScroll) {
        const offset = Math.min(Math.max(0, live.layout.totalHeight - live.viewportHeight), Math.max(0, logicalOffset));
        // レス一覧と同様、可視行と移動先を一度のReact更新で渡す。
        // 全行の高さ確定・配置通知・前のscrollイベントの往復は待たない。
        const previous = pendingRef.current;
        originRangeRef.current = previous
          ? getBoardVirtualizedRange(live.layout, previous.logicalOffset, live.viewportHeight, 0)
          : null;
        pendingRef.current = { logicalOffset: offset, modelId: live.renderModelId, sequence, ended };
        busyRef.current = true;
        updateScrollOffsetRef.current?.(offset - correctionDebtRef.current, timestamp);
        requestedRef.current(sequence);
        tryApply();
        return;
      }
      originRangeRef.current = getBoardVirtualizedRange(
        live.layout,
        physicalScrollOffsetRef.current + correctionDebtRef.current,
        live.viewportHeight,
        Math.max(420, live.viewportHeight * HOME_SCROLL_RESERVE_VIEWPORTS),
      );
      pendingRef.current = { logicalOffset, modelId: live.renderModelId, sequence, ended };
      busyRef.current = true;
      updateScrollOffsetRef.current?.(logicalOffset - correctionDebtRef.current, timestamp);
      requestedRef.current(sequence);
      tryApply();
    },
    [
      busyRef,
      atomicScroll,
      correctionDebtRef,
      liveLayoutRef,
      originRangeRef,
      physicalScrollOffsetRef,
      tryApply,
      updateScrollOffsetRef,
    ],
  );
  useLayoutEffect(() => {
    prepareRef.current = prepare;
  });
  /** 指の追従はUIに残し、RNへは16msごとの最新要求と最後の位置を渡す。 */
  const requestScroll = useCallback(
    (offset: number, force = false, ended = false) => {
      "worklet";
      const timestamp = performance.now();
      if (!force && timestamp - nativeLastRequestTime.get() < 16) return;
      nativeLastRequestTime.set(timestamp);
      nativeLatestOffset.set(offset);
      nativeLatestEnded.set(ended);
      if (atomicScroll ? nativePreparationWindow.get() : nativePreparing.get()) return;
      const sequence = nativeSequence.get() + 1;
      nativeSequence.set(sequence);
      nativePreparing.set(true);
      nativePreparationWindow.set(true);
      scheduleOnRN(prepare, offset, sequence, timestamp, ended);
    },
    [
      atomicScroll,
      nativeLastRequestTime,
      nativeLatestEnded,
      nativeLatestOffset,
      nativePreparing,
      nativePreparationWindow,
      nativeSequence,
      prepare,
    ],
  );
  /** 本文の直接操作が始まった時は、残っていたバー要求を破棄して実位置に戻す。 */
  const cancelPreparation = useCallback(() => {
    if (!busyRef.current) return;
    pendingRef.current = null;
    cancelStageRef.current?.();
    busyRef.current = false;
    originRangeRef.current = null;
    scheduleOnUI(invalidatePreparedOffset);
    updateScrollOffsetRef.current?.(physicalScrollOffsetRef.current, performance.now());
    releasedRef.current();
  }, [busyRef, invalidatePreparedOffset, originRangeRef, physicalScrollOffsetRef, updateScrollOffsetRef]);
  return { busyRef, originRangeRef, nativePreparing, requestScroll, cancelPreparation, acknowledgeNativeScroll };
}
