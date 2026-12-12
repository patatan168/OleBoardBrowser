/** スクロールアンカーのネイティブ到達確認を継続するための状態。 */
export type ScrollAnchorSettlementState = {
  awaitingFrames: number;
  awaitingNativeScrollRevision: number | null;
  matchingFrames: number;
};

/** 1フレーム分のアンカー到達状況。 */
export type ScrollAnchorSettlementObservation = {
  actualOffset: number;
  correctionPending: boolean;
  expectedOffset: number;
  nativeObservationFresh: boolean;
  nativeScrollRevision: number;
  targetLayoutReady: boolean;
  viewportReady: boolean;
};

/** 次のフレームへ渡す状態と、ネイティブへ再適用する必要性。 */
export type ScrollAnchorSettlementResult = {
  complete: boolean;
  consumesCheckBudget: boolean;
  shouldApply: boolean;
  state: ScrollAnchorSettlementState;
};

/** 新しいアンカー要求用の到達確認状態を作る。 */
export function createScrollAnchorSettlementState(): ScrollAnchorSettlementState {
  return { awaitingFrames: 0, awaitingNativeScrollRevision: null, matchingFrames: 0 };
}

/**
 * レイアウト待機をタイムアウト扱いせず、native位置を実際に検証したフレームだけ残回数を減らす。
 * @param remainingChecks 残っている有効確認回数。
 * @param result 現在フレームの到達判定。
 * @returns 次フレームへ渡す残回数。
 */
export function consumeScrollAnchorSettlementCheckBudget(
  remainingChecks: number,
  result: ScrollAnchorSettlementResult,
): number {
  return result.consumesCheckBudget ? Math.max(0, remainingChecks - 1) : Math.max(0, remainingChecks);
}

/**
 * 命令直後の楽観的な座標ではなく、ネイティブイベントで確認できた位置から到達状態を進める。
 *
 * @param state 前フレームまでの到達確認状態。
 * @param observation 現在のモデル・レイアウト・ネイティブ位置。
 * @param requiredMatchingFrames 完了に必要な連続一致フレーム数。
 * @param tolerance 許容するoffset差。
 * @param nativeResponseRetryFrames nativeイベントが省略された場合に再送するまでのフレーム数。
 * @returns 再適用、待機、完了の判定と次状態。
 */
export function advanceScrollAnchorSettlement(
  state: ScrollAnchorSettlementState,
  observation: ScrollAnchorSettlementObservation,
  requiredMatchingFrames = 3,
  tolerance = 1,
  nativeResponseRetryFrames = 3,
): ScrollAnchorSettlementResult {
  if (!observation.viewportReady || observation.correctionPending || !observation.targetLayoutReady) {
    return {
      complete: false,
      consumesCheckBudget: false,
      shouldApply: false,
      state: createScrollAnchorSettlementState(),
    };
  }

  const nativeResponsePending =
    state.awaitingNativeScrollRevision !== null &&
    observation.nativeScrollRevision < state.awaitingNativeScrollRevision;
  const awaitingFrames = state.awaitingFrames + 1;
  if (nativeResponsePending && awaitingFrames < Math.max(1, nativeResponseRetryFrames)) {
    return {
      complete: false,
      consumesCheckBudget: true,
      shouldApply: false,
      state: { ...state, awaitingFrames },
    };
  }

  const matches = Math.abs(observation.actualOffset - observation.expectedOffset) <= tolerance;
  if (nativeResponsePending || !observation.nativeObservationFresh || !matches) {
    return {
      complete: false,
      consumesCheckBudget: true,
      shouldApply: true,
      state: {
        awaitingFrames: 0,
        awaitingNativeScrollRevision: observation.nativeScrollRevision + 1,
        matchingFrames: 0,
      },
    };
  }

  const matchingFrames = state.matchingFrames + 1;
  return {
    complete: matchingFrames >= Math.max(1, requiredMatchingFrames),
    consumesCheckBudget: true,
    shouldApply: false,
    state: { awaitingFrames: 0, awaitingNativeScrollRevision: null, matchingFrames },
  };
}
