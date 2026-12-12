import assert from "node:assert/strict";
import test from "node:test";
import {
  advanceScrollAnchorSettlement,
  consumeScrollAnchorSettlementCheckBudget,
  createScrollAnchorSettlementState,
} from "./scrollAnchorSettlement.ts";

const targetOffset = 8_024;

const observation = (overrides = {}) => ({
  actualOffset: 0,
  correctionPending: false,
  expectedOffset: targetOffset,
  nativeObservationFresh: true,
  nativeScrollRevision: 7,
  targetLayoutReady: true,
  viewportReady: true,
  ...overrides,
});

test("旧viewportで待機し、nativeの丸め後は再適用して実到達後だけ完了する", () => {
  let state = createScrollAnchorSettlementState();

  let result = advanceScrollAnchorSettlement(state, observation({ viewportReady: false }));
  assert.equal(result.shouldApply, false);
  assert.equal(result.complete, false);
  state = result.state;

  result = advanceScrollAnchorSettlement(state, observation());
  assert.equal(result.shouldApply, true);
  assert.equal(result.state.awaitingNativeScrollRevision, 8);
  state = result.state;

  // scrollTo直後にJS上の希望座標だけが変わっても、nativeイベントを受けるまでは完了しない。
  result = advanceScrollAnchorSettlement(state, observation({ actualOffset: targetOffset, nativeScrollRevision: 7 }));
  assert.equal(result.shouldApply, false);
  assert.equal(result.complete, false);
  state = result.state;

  // 同じ座標へ丸められてnativeイベントが省略されても、有限フレーム後に要求を再送する。
  result = advanceScrollAnchorSettlement(state, observation({ nativeScrollRevision: 7 }));
  assert.equal(result.shouldApply, false);
  state = result.state;
  result = advanceScrollAnchorSettlement(state, observation({ nativeScrollRevision: 7 }));
  assert.equal(result.shouldApply, true);
  assert.equal(result.state.awaitingNativeScrollRevision, 8);
  state = result.state;

  // 旧コンテンツ高により先頭へ丸められたnative応答を受けたら、最新モデルへ再適用する。
  result = advanceScrollAnchorSettlement(state, observation({ nativeScrollRevision: 8 }));
  assert.equal(result.shouldApply, true);
  assert.equal(result.complete, false);
  assert.equal(result.state.awaitingNativeScrollRevision, 9);
  state = result.state;

  for (let frame = 1; frame <= 3; frame += 1) {
    result = advanceScrollAnchorSettlement(state, observation({ actualOffset: targetOffset, nativeScrollRevision: 9 }));
    assert.equal(result.complete, frame === 3);
    state = result.state;
  }
});

test("旧コンテンツ末尾へ丸められた場合は最新レス末尾のnative到達まで完了しない", () => {
  const oldResponseEnd = 1_408;
  const latestResponseEnd = 1_808;
  let state = createScrollAnchorSettlementState();

  let result = advanceScrollAnchorSettlement(
    state,
    observation({
      actualOffset: oldResponseEnd,
      expectedOffset: latestResponseEnd,
      nativeObservationFresh: false,
      targetLayoutReady: false,
    }),
  );
  assert.equal(result.shouldApply, false);
  assert.equal(result.consumesCheckBudget, false);
  state = result.state;

  result = advanceScrollAnchorSettlement(
    state,
    observation({
      actualOffset: oldResponseEnd,
      expectedOffset: latestResponseEnd,
      nativeObservationFresh: false,
    }),
  );
  assert.equal(result.shouldApply, true);
  assert.equal(result.complete, false);
  state = result.state;

  // 希望offsetへの命令後も、旧native末尾からの応答しかなければ最新末尾へ再送する。
  result = advanceScrollAnchorSettlement(
    state,
    observation({
      actualOffset: oldResponseEnd,
      expectedOffset: latestResponseEnd,
      nativeScrollRevision: 8,
    }),
  );
  assert.equal(result.shouldApply, true);
  assert.equal(result.complete, false);
  state = result.state;

  for (let frame = 1; frame <= 3; frame += 1) {
    result = advanceScrollAnchorSettlement(
      state,
      observation({
        actualOffset: latestResponseEnd,
        expectedOffset: latestResponseEnd,
        nativeScrollRevision: 9,
      }),
    );
    assert.equal(result.complete, frame === 3);
    state = result.state;
  }
});

test("連続一致の途中でoffsetが外れたら、一致回数を破棄して再適用する", () => {
  const matching = observation({ actualOffset: targetOffset });
  let result = advanceScrollAnchorSettlement(createScrollAnchorSettlementState(), matching);
  result = advanceScrollAnchorSettlement(result.state, matching);
  assert.equal(result.state.matchingFrames, 2);

  result = advanceScrollAnchorSettlement(result.state, observation());
  assert.equal(result.shouldApply, true);
  assert.equal(result.state.matchingFrames, 0);
  assert.equal(result.state.awaitingNativeScrollRevision, 8);
});

test("対象セルの実測前と高さ補正中は一致フレームに数えない", () => {
  const initial = createScrollAnchorSettlementState();
  const matching = observation({ actualOffset: targetOffset });

  const unmeasured = advanceScrollAnchorSettlement(initial, {
    ...matching,
    nativeObservationFresh: false,
    targetLayoutReady: false,
  });
  assert.equal(unmeasured.complete, false);
  assert.equal(unmeasured.consumesCheckBudget, false);
  assert.equal(unmeasured.state.matchingFrames, 0);
  assert.equal(consumeScrollAnchorSettlementCheckBudget(1, unmeasured), 1);

  const correcting = advanceScrollAnchorSettlement(initial, {
    ...matching,
    correctionPending: true,
  });
  assert.equal(correcting.complete, false);
  assert.equal(correcting.consumesCheckBudget, false);
  assert.equal(correcting.state.matchingFrames, 0);
  assert.equal(consumeScrollAnchorSettlementCheckBudget(1, correcting), 1);

  const awaiting = advanceScrollAnchorSettlement(initial, observation()).state;
  const interruptedAwait = advanceScrollAnchorSettlement(awaiting, {
    ...matching,
    correctionPending: true,
  });
  assert.deepEqual(interruptedAwait.state, createScrollAnchorSettlementState());
});

test("viewport未反映中は最後の確認回数を保持し、反映後のnative確認に使う", () => {
  const waiting = advanceScrollAnchorSettlement(
    createScrollAnchorSettlementState(),
    observation({ viewportReady: false }),
  );
  assert.equal(waiting.consumesCheckBudget, false);
  assert.equal(consumeScrollAnchorSettlementCheckBudget(1, waiting), 1);

  const attempted = advanceScrollAnchorSettlement(createScrollAnchorSettlementState(), observation());
  assert.equal(attempted.consumesCheckBudget, true);
  assert.equal(consumeScrollAnchorSettlementCheckBudget(1, attempted), 0);
});

test("すでにnative実位置が一致する場合は、追加イベントなしでも安定後に完了する", () => {
  const matching = observation({ actualOffset: targetOffset });
  let state = createScrollAnchorSettlementState();
  for (let frame = 1; frame <= 3; frame += 1) {
    const result = advanceScrollAnchorSettlement(state, matching);
    assert.equal(result.complete, frame === 3);
    state = result.state;
  }
});

test("古いnative観測値が復元先と一致しても、再適用後の応答までは完了しない", () => {
  const staleMatching = observation({
    actualOffset: targetOffset,
    nativeObservationFresh: false,
  });
  let result = advanceScrollAnchorSettlement(createScrollAnchorSettlementState(), staleMatching);
  assert.equal(result.shouldApply, true);
  assert.equal(result.complete, false);
  assert.equal(result.state.awaitingNativeScrollRevision, 8);

  result = advanceScrollAnchorSettlement(result.state, staleMatching);
  assert.equal(result.shouldApply, false);
  assert.equal(result.complete, false);

  const freshMatching = observation({ actualOffset: targetOffset, nativeScrollRevision: 8 });
  for (let frame = 1; frame <= 3; frame += 1) {
    result = advanceScrollAnchorSettlement(result.state, freshMatching);
    assert.equal(result.complete, frame === 3);
  }
});

test("viewportが再変化したら、それまでの連続一致を破棄する", () => {
  const matching = observation({ actualOffset: targetOffset });
  const first = advanceScrollAnchorSettlement(createScrollAnchorSettlementState(), matching);
  assert.equal(first.state.matchingFrames, 1);

  const resized = advanceScrollAnchorSettlement(first.state, { ...matching, viewportReady: false });
  assert.equal(resized.complete, false);
  assert.deepEqual(resized.state, createScrollAnchorSettlementState());
});
