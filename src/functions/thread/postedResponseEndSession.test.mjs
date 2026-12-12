import assert from "node:assert/strict";
import test from "node:test";
import {
  createPostedResponseEndSessionState,
  isPostedResponseEndSessionLocked,
  reducePostedResponseEndSession,
} from "./postedResponseEndSession.ts";

const threadUrl = "https://example.com/test/read.cgi/news/1/";

function apply(state, event) {
  return reducePostedResponseEndSession(state, event);
}

function acceptPost(state, currentResponseCount = 100) {
  return apply(state, { currentResponseCount, type: "post-accepted", url: threadUrl });
}

function observeResponse(state, sessionId, responseCount = 101) {
  return apply(state, { responseCount, sessionId, type: "response-observed", url: threadUrl });
}

function startEndRequest(state, sessionId, requestId) {
  return apply(state, { requestId, sessionId, type: "end-request-started" });
}

test("投稿レスと既読線を先に反映し、一度の末尾到達で完了する", () => {
  let result = observeResponse(acceptPost(createPostedResponseEndSessionState()).state, 1);
  const boundaryIndex = result.effects.findIndex((effect) => effect.type === "set-read-boundary");
  const requestIndex = result.effects.findIndex((effect) => effect.type === "request-content-end");
  assert.ok(boundaryIndex >= 0 && boundaryIndex < requestIndex);
  assert.equal(result.effects[boundaryIndex].responseCount, 101);
  result = startEndRequest(result.state, 1, 10);
  result = apply(result.state, { readBoundaryResponseNumber: 101, requestId: 10, type: "child-settled" });
  assert.equal(result.state.session, null);
  assert.deepEqual(result.effects, [{ outcome: "completed", sessionId: 1, type: "session-ended" }]);
});

test("追従中の追加レスでも既読線を先に更新し、到達後に線を付け替えない", () => {
  let result = observeResponse(acceptPost(createPostedResponseEndSessionState()).state, 1);
  result = startEndRequest(result.state, 1, 10);
  result = observeResponse(result.state, 1, 104);
  assert.deepEqual(result.effects, [{ responseCount: 104, sessionId: 1, type: "set-read-boundary" }]);
  result = apply(result.state, { readBoundaryResponseNumber: 104, requestId: 10, type: "child-settled" });
  assert.equal(result.state.session, null);
  assert.deepEqual(result.effects, [{ outcome: "completed", sessionId: 1, type: "session-ended" }]);
});

test("境界の描画が遅れた場合も、同じ末尾要求で再確認して完了する", () => {
  let result = acceptPost(createPostedResponseEndSessionState());
  assert.equal(result.state.session?.phase, "waiting");
  assert.equal(isPostedResponseEndSessionLocked(result.state), false);
  assert.deepEqual(result.effects, [{ sessionId: 1, type: "start-post-refresh", url: threadUrl }]);

  result = observeResponse(result.state, 1);
  assert.equal(result.state.session?.phase, "observed");
  assert.equal(result.state.session?.responseCount, 101);
  assert.equal(isPostedResponseEndSessionLocked(result.state), true);
  assert.deepEqual(result.effects, [
    { sessionId: 1, type: "stop-post-refresh" },
    { responseCount: 101, sessionId: 1, type: "prepare-content-end" },
    { responseCount: 101, sessionId: 1, type: "set-read-boundary" },
    { sessionId: 1, type: "request-content-end" },
  ]);

  result = startEndRequest(result.state, 1, 11);
  assert.equal(result.state.session?.phase, "following");
  assert.equal(result.state.session?.endRequestId, 11);
  result = apply(result.state, { readBoundaryResponseNumber: 100, requestId: 11, type: "child-settled" });
  assert.equal(result.state.session?.phase, "boundary");
  assert.deepEqual(result.effects, [{ responseCount: 101, sessionId: 1, type: "set-read-boundary" }]);

  result = apply(result.state, { responseCount: 101, sessionId: 1, type: "read-boundary-applied" });
  assert.equal(result.state.session?.phase, "following");
  assert.equal(result.state.session?.endRequestId, 11);
  assert.deepEqual(result.effects, []);
  result = apply(result.state, { readBoundaryResponseNumber: 101, requestId: 11, type: "child-settled" });
  assert.equal(result.state.session, null);
  assert.equal(isPostedResponseEndSessionLocked(result.state), false);
  assert.deepEqual(result.effects, [{ outcome: "completed", sessionId: 1, type: "session-ended" }]);
});

test("連続投稿は未反映件数をbaselineへ積み、古い投稿世代の取得通知を無視する", () => {
  const first = acceptPost(createPostedResponseEndSessionState(), 100);
  const second = acceptPost(first.state, 100);
  assert.equal(second.state.session?.id, 2);
  assert.equal(second.state.session?.baselineResponseCount, 101);
  assert.deepEqual(second.effects, [
    { sessionId: 1, type: "stop-post-refresh" },
    { outcome: "superseded", sessionId: 1, type: "session-ended" },
    { sessionId: 2, type: "start-post-refresh", url: threadUrl },
  ]);

  const stale = observeResponse(second.state, 1, 102);
  assert.strictEqual(stale.state, second.state);
  assert.deepEqual(stale.effects, []);
  const equalToBaseline = observeResponse(second.state, 2, 101);
  assert.strictEqual(equalToBaseline.state, second.state);
  assert.equal(observeResponse(second.state, 2, 102).state.session?.phase, "observed");

  const caughtUp = acceptPost(observeResponse(second.state, 2, 102).state, 103);
  assert.equal(caughtUp.state.session?.baselineResponseCount, 103);

  const observedBeforeReactCommit = observeResponse(first.state, 1, 105).state;
  const acceptedWhileRefIsStale = acceptPost(observedBeforeReactCommit, 100);
  assert.equal(acceptedWhileRefIsStale.state.session?.baselineResponseCount, 105);
  assert.equal(observeResponse(acceptedWhileRefIsStale.state, 2, 105).state.session?.phase, "waiting");
  assert.equal(observeResponse(acceptedWhileRefIsStale.state, 2, 106).state.session?.phase, "observed");
});

test("追従中のモデル更新は同じrequestIdへ再ターゲットし、末尾要求を増やさない", () => {
  let state = observeResponse(acceptPost(createPostedResponseEndSessionState()).state, 1).state;
  state = startEndRequest(state, 1, 20).state;
  const updated = observeResponse(state, 1, 104);
  assert.equal(updated.state.session?.responseCount, 104);
  assert.equal(updated.state.session?.endRequestId, 20);
  assert.deepEqual(updated.effects, [{ responseCount: 104, sessionId: 1, type: "set-read-boundary" }]);

  const settled = apply(updated.state, {
    readBoundaryResponseNumber: 101,
    requestId: 20,
    type: "child-settled",
  });
  assert.deepEqual(settled.effects, [{ responseCount: 104, sessionId: 1, type: "set-read-boundary" }]);
});

test("境界待ち中にレス数が増えた場合は最新境界だけを受け付け、同じrequestIdで追従する", () => {
  let state = observeResponse(acceptPost(createPostedResponseEndSessionState()).state, 1).state;
  state = startEndRequest(state, 1, 21).state;
  state = apply(state, { readBoundaryResponseNumber: 100, requestId: 21, type: "child-settled" }).state;

  const updated = observeResponse(state, 1, 103);
  assert.equal(updated.state.session?.endRequestId, 21);
  assert.deepEqual(updated.effects, [{ responseCount: 103, sessionId: 1, type: "set-read-boundary" }]);
  const staleBoundary = apply(updated.state, {
    responseCount: 101,
    sessionId: 1,
    type: "read-boundary-applied",
  });
  assert.strictEqual(staleBoundary.state, updated.state);

  const latestBoundary = apply(updated.state, {
    responseCount: 103,
    sessionId: 1,
    type: "read-boundary-applied",
  });
  assert.equal(latestBoundary.state.session?.phase, "following");
  assert.equal(latestBoundary.state.session?.endRequestId, 21);
  assert.deepEqual(latestBoundary.effects, []);
});

test("検索中にレスを観測しても追従せず、検索終了後に同じセッションを再開する", () => {
  let result = apply(acceptPost(createPostedResponseEndSessionState()).state, {
    paused: true,
    type: "search-pause-changed",
  });
  result = observeResponse(result.state, 1);
  assert.equal(result.state.session?.phase, "observed");
  assert.deepEqual(result.effects, [
    { sessionId: 1, type: "stop-post-refresh" },
    { responseCount: 101, sessionId: 1, type: "prepare-content-end" },
  ]);

  result = apply(result.state, { paused: false, type: "search-pause-changed" });
  assert.equal(result.state.session?.phase, "observed");
  assert.deepEqual(result.effects, [
    { responseCount: 101, sessionId: 1, type: "set-read-boundary" },
    { sessionId: 1, type: "request-content-end" },
  ]);
  assert.equal(startEndRequest(result.state, 1, 29).state.session?.phase, "following");
});

test("通常更新は専用取得と末尾要求を一時停止し、完了時に必要な処理だけ再開する", () => {
  let result = acceptPost(createPostedResponseEndSessionState());
  result = apply(result.state, { paused: true, type: "refresh-pause-changed" });
  assert.equal(result.state.session?.postRefreshPaused, true);
  assert.deepEqual(result.effects, [{ sessionId: 1, type: "stop-post-refresh" }]);
  result = apply(result.state, { paused: false, type: "refresh-pause-changed" });
  assert.equal(result.state.session?.postRefreshActive, true);
  assert.deepEqual(result.effects, [{ sessionId: 1, type: "start-post-refresh", url: threadUrl }]);

  result = observeResponse(result.state, 1);
  result = startEndRequest(result.state, 1, 30);
  result = apply(result.state, { paused: true, type: "refresh-pause-changed" });
  assert.equal(result.state.session?.phase, "observed");
  assert.deepEqual(result.effects, [{ requestId: 30, sessionId: 1, type: "interrupt-content-end" }]);
  result = apply(result.state, { paused: false, type: "refresh-pause-changed" });
  assert.equal(result.state.session?.phase, "observed");
  assert.deepEqual(result.effects, [
    { responseCount: 101, sessionId: 1, type: "set-read-boundary" },
    { sessionId: 1, type: "request-content-end" },
  ]);
});

test("検索と通常更新が重なる場合は、両方が終わるまで末尾要求を再開しない", () => {
  let state = observeResponse(acceptPost(createPostedResponseEndSessionState()).state, 1).state;
  state = startEndRequest(state, 1, 40).state;
  let result = apply(state, { paused: true, type: "search-pause-changed" });
  assert.deepEqual(result.effects, [{ requestId: 40, sessionId: 1, type: "interrupt-content-end" }]);
  result = apply(result.state, { paused: true, type: "refresh-pause-changed" });
  assert.deepEqual(result.effects, []);
  result = apply(result.state, { paused: false, type: "search-pause-changed" });
  assert.deepEqual(result.effects, []);
  result = apply(result.state, { paused: false, type: "refresh-pause-changed" });
  assert.deepEqual(result.effects, [
    { responseCount: 101, sessionId: 1, type: "set-read-boundary" },
    { sessionId: 1, type: "request-content-end" },
  ]);
});

test("境界描画がpause中に完了した場合は、pause解除まで二度目の追従を保留する", () => {
  let state = observeResponse(acceptPost(createPostedResponseEndSessionState()).state, 1).state;
  state = startEndRequest(state, 1, 50).state;
  state = apply(state, { readBoundaryResponseNumber: 100, requestId: 50, type: "child-settled" }).state;
  let result = apply(state, { paused: true, type: "search-pause-changed" });
  assert.deepEqual(result.effects, [{ requestId: 50, sessionId: 1, type: "interrupt-content-end" }]);
  state = result.state;
  result = apply(state, { responseCount: 101, sessionId: 1, type: "read-boundary-applied" });
  assert.equal(result.state.session?.phase, "boundary");
  assert.equal(result.state.session?.boundaryApplied, true);
  assert.deepEqual(result.effects, []);
  result = apply(result.state, { paused: false, type: "search-pause-changed" });
  assert.equal(result.state.session?.phase, "boundary");
  assert.deepEqual(result.effects, [{ sessionId: 1, type: "request-content-end" }]);
  assert.equal(startEndRequest(result.state, 1, 51).state.session?.phase, "following");
});

test("pauseで旧要求を止めた後は、旧requestIdの全終端通知を無視する", () => {
  let state = observeResponse(acceptPost(createPostedResponseEndSessionState()).state, 1).state;
  state = startEndRequest(state, 1, 60).state;
  state = apply(state, { paused: true, type: "search-pause-changed" }).state;
  state = apply(state, { paused: false, type: "search-pause-changed" }).state;
  state = startEndRequest(state, 1, 61).state;

  for (const event of [
    { readBoundaryResponseNumber: 101, requestId: 60, type: "child-settled" },
    { reason: "other", requestId: 60, type: "child-interrupted" },
    { requestId: 60, type: "child-stalled" },
  ]) {
    const stale = apply(state, event);
    assert.strictEqual(stale.state, state);
    assert.deepEqual(stale.effects, []);
  }
});

test("子のinterruptedとstalledは必ず終端し、追従ロックを解放する", () => {
  for (const [type, outcome] of [
    ["child-interrupted", "interrupted"],
    ["child-stalled", "stalled"],
  ]) {
    let state = observeResponse(acceptPost(createPostedResponseEndSessionState()).state, 1).state;
    state = startEndRequest(state, 1, 70).state;
    const result = apply(state, {
      requestId: 70,
      type,
      ...(type === "child-interrupted" ? { reason: "other" } : {}),
    });
    assert.equal(result.state.session, null);
    assert.equal(isPostedResponseEndSessionLocked(result.state), false);
    assert.deepEqual(result.effects, [{ outcome, sessionId: 1, type: "session-ended" }]);
  }
});

test("投稿追従中のdragは同じセッションを保ち、release後に新しい末尾要求を発行する", () => {
  let state = observeResponse(acceptPost(createPostedResponseEndSessionState()).state, 1).state;
  state = startEndRequest(state, 1, 72).state;
  const begun = apply(state, { type: "gesture-started" });
  assert.deepEqual(begun.effects, [{ requestId: 72, sessionId: 1, type: "interrupt-content-end" }]);
  const interrupted = apply(begun.state, { reason: "user-drag", requestId: 72, type: "child-interrupted" });
  assert.strictEqual(interrupted.state, begun.state);
  assert.equal(interrupted.state.session?.phase, "observed");
  assert.equal(interrupted.state.session?.endRequestId, null);
  assert.deepEqual(interrupted.effects, []);
  const released = apply(interrupted.state, { type: "gesture-released" });
  assert.deepEqual(released.effects, [
    { responseCount: 101, sessionId: 1, type: "set-read-boundary" },
    { sessionId: 1, type: "request-content-end" },
  ]);
});

test("投稿待ちのdrag中にレスを観測してもreleaseまでは末尾要求を発行しない", () => {
  const waiting = acceptPost(createPostedResponseEndSessionState());
  const begun = apply(waiting.state, { type: "gesture-started" });
  assert.equal(begun.state.gestureActive, true);
  assert.equal(begun.state.session?.phase, "waiting");
  assert.equal(isPostedResponseEndSessionLocked(begun.state), true);
  assert.deepEqual(begun.effects, []);

  const observed = observeResponse(begun.state, 1);
  assert.equal(observed.state.gestureActive, true);
  assert.equal(observed.state.session?.phase, "observed");
  assert.deepEqual(observed.effects, [
    { sessionId: 1, type: "stop-post-refresh" },
    { responseCount: 101, sessionId: 1, type: "prepare-content-end" },
  ]);

  const released = apply(observed.state, { type: "gesture-released" });
  assert.equal(released.state.gestureActive, false);
  assert.deepEqual(released.effects, [
    { responseCount: 101, sessionId: 1, type: "set-read-boundary" },
    { sessionId: 1, type: "request-content-end" },
  ]);
});

test("既読境界のモデル再追従中にstalledとなってもロックを残さない", () => {
  let state = observeResponse(acceptPost(createPostedResponseEndSessionState()).state, 1).state;
  state = startEndRequest(state, 1, 71).state;
  state = apply(state, { readBoundaryResponseNumber: 100, requestId: 71, type: "child-settled" }).state;
  const stalled = apply(state, { requestId: 71, type: "child-stalled" });
  assert.equal(stalled.state.session, null);
  assert.equal(isPostedResponseEndSessionLocked(stalled.state), false);
  assert.deepEqual(stalled.effects, [{ outcome: "stalled", sessionId: 1, type: "session-ended" }]);
});

test("要求を発行できない場合もstalledとしてロックを解放する", () => {
  const following = observeResponse(acceptPost(createPostedResponseEndSessionState()).state, 1).state;
  const result = apply(following, { sessionId: 1, type: "end-request-unavailable" });
  assert.equal(result.state.session, null);
  assert.equal(isPostedResponseEndSessionLocked(result.state), false);
  assert.deepEqual(result.effects, [{ outcome: "stalled", sessionId: 1, type: "session-ended" }]);
});

test("ユーザー操作はDAT待ちだけ維持し、観測後の追従は子要求も含めて終了する", () => {
  const waiting = acceptPost(createPostedResponseEndSessionState()).state;
  const waitingInterrupted = apply(waiting, { type: "user-interrupted" });
  assert.strictEqual(waitingInterrupted.state, waiting);

  let following = observeResponse(waiting, 1).state;
  following = startEndRequest(following, 1, 80).state;
  const interrupted = apply(following, { type: "user-interrupted" });
  assert.equal(interrupted.state.session, null);
  assert.deepEqual(interrupted.effects, [
    { requestId: 80, sessionId: 1, type: "interrupt-content-end" },
    { outcome: "interrupted", sessionId: 1, type: "session-ended" },
  ]);
});

test("effect実行前に世代が変わった末尾要求は、開始通知時点で子から取り消す", () => {
  const firstFollowing = observeResponse(acceptPost(createPostedResponseEndSessionState()).state, 1).state;
  const secondWaiting = acceptPost(firstFollowing, 101).state;
  const staleStart = startEndRequest(secondWaiting, 1, 90);
  assert.strictEqual(staleStart.state, secondWaiting);
  assert.deepEqual(staleStart.effects, [{ requestId: 90, sessionId: 1, type: "interrupt-content-end" }]);
});

test("通常更新中の投稿は専用取得を開始せず、通常更新終了後に同じ世代で開始する", () => {
  const state = apply(createPostedResponseEndSessionState(), { paused: true, type: "refresh-pause-changed" }).state;
  let result = acceptPost(state);
  assert.equal(result.state.session?.postRefreshPaused, true);
  assert.deepEqual(result.effects, []);
  result = apply(result.state, { paused: false, type: "refresh-pause-changed" });
  assert.deepEqual(result.effects, [{ sessionId: 1, type: "start-post-refresh", url: threadUrl }]);

  const ended = apply(result.state, { sessionId: 1, type: "post-refresh-ended" });
  assert.equal(ended.state.session?.phase, "waiting");
  assert.equal(ended.state.session?.postRefreshActive, false);
  assert.deepEqual(ended.effects, []);
});

test("明示取消は専用取得・子要求を止め、セッションを解除する", () => {
  let state = observeResponse(acceptPost(createPostedResponseEndSessionState()).state, 1).state;
  state = startEndRequest(state, 1, 100).state;
  const result = apply(state, { type: "cancelled" });
  assert.equal(result.state.session, null);
  assert.deepEqual(result.effects, [
    { requestId: 100, sessionId: 1, type: "interrupt-content-end" },
    { outcome: "cancelled", sessionId: 1, type: "session-ended" },
  ]);
});
