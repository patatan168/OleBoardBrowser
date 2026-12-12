import assert from "node:assert/strict";
import test from "node:test";
import {
  createPostedResponseEndSessionState,
  isPostedResponseEndSessionLocked,
  reducePostedResponseEndSession,
} from "./postedResponseEndSession.ts";
import {
  createPullUpRefreshGesture,
  measureResponseEndGeometry,
  observePullUpRefreshGesture,
  PULL_UP_REFRESH_DISTANCE,
  resolvePullUpRefreshRelease,
  resolvePullUpResponseEndGeometry,
} from "./pullUpRefresh.ts";
import { createResponseEndNavigationState, reduceResponseEndNavigation } from "./responseEndNavigation.ts";

const threadUrl = "https://example.com/test/read.cgi/news/1/";

const geometry = (overrides = {}) => ({
  correctionPending: false,
  endOffset: 1_400,
  footerHeight: 88,
  layoutReady: true,
  maximumOffset: 1_488,
  ...overrides,
});

const request = (overrides = {}) => ({
  geometry: geometry(),
  modelRevision: 1,
  nativeObservationFresh: true,
  nativeOffset: 0,
  nativeScrollRevision: 0,
  owner: "posted-response",
  requestId: 101,
  type: "REQUEST",
  ...overrides,
});

const applyNavigation = (state, event) => reduceResponseEndNavigation(state, event);

const applyPosted = (state, event) => reducePostedResponseEndSession(state, event);

const findEffect = (effects, type) => effects.find((effect) => effect.type === type);

test("footerLayoutとcontentSizeの通知順が逆でも同じレス末尾と更新可能状態へ収束する", () => {
  for (const order of [
    ["footer-layout", "content-size"],
    ["content-size", "footer-layout"],
  ]) {
    let state = applyNavigation(
      createResponseEndNavigationState(),
      request({ geometry: undefined, requestId: order[0] === "footer-layout" ? 1 : 2 }),
    ).state;
    let footerHeight = 0;
    let maximumOffset = 1_400;
    let nativeOffset = 0;
    let nativeScrollRevision = 0;

    for (const eventName of order) {
      if (eventName === "footer-layout") footerHeight = 88;
      if (eventName === "content-size") maximumOffset = 1_488;
      let transition = applyNavigation(state, {
        geometry: geometry({ footerHeight, maximumOffset }),
        modelRevision: 1,
        nativeObservationFresh: true,
        nativeOffset,
        nativeScrollRevision,
        type: "LAYOUT_CHANGED",
      });
      state = transition.state;

      const scroll = findEffect(transition.effects, "SCROLL_TO_END");
      if (scroll) {
        nativeOffset = scroll.offset;
        nativeScrollRevision += 1;
        transition = applyNavigation(state, {
          modelRevision: 1,
          nativeOffset,
          nativeScrollRevision,
          type: "NATIVE_SCROLL",
        });
        state = transition.state;
      }
    }

    assert.equal(state.status, "settled", order.join(" -> "));
    assert.equal(state.nativeOffset, 1_400, order.join(" -> "));
    assert.equal(state.geometry?.pullUpReady, true, order.join(" -> "));
  }
});

test("モデル変更後は旧native末尾のclampを経ても同じrequestIdで新末尾へ再追従する", () => {
  let transition = applyNavigation(
    createResponseEndNavigationState(),
    request({
      geometry: geometry({ endOffset: 1_000, maximumOffset: 1_088 }),
      nativeOffset: 1_000,
      requestId: 201,
    }),
  );
  assert.equal(transition.state.status, "settled");

  transition = applyNavigation(transition.state, { modelRevision: 2, type: "MODEL_CHANGED" });
  assert.equal(transition.state.requestId, 201);
  assert.equal(transition.state.status, "seeking");

  transition = applyNavigation(transition.state, {
    geometry: geometry({ endOffset: 1_400, maximumOffset: 1_000 }),
    modelRevision: 2,
    nativeObservationFresh: true,
    nativeOffset: 1_000,
    nativeScrollRevision: 0,
    type: "LAYOUT_CHANGED",
  });
  assert.equal(transition.state.geometry?.endReachable, false);
  assert.deepEqual(transition.effects, []);

  transition = applyNavigation(transition.state, {
    geometry: geometry({ endOffset: 1_400, maximumOffset: 1_488 }),
    modelRevision: 2,
    nativeObservationFresh: true,
    nativeOffset: 1_000,
    nativeScrollRevision: 0,
    type: "LAYOUT_CHANGED",
  });
  assert.deepEqual(findEffect(transition.effects, "SCROLL_TO_END"), {
    modelRevision: 2,
    offset: 1_400,
    owner: "posted-response",
    requestId: 201,
    type: "SCROLL_TO_END",
  });

  transition = applyNavigation(transition.state, {
    modelRevision: 2,
    nativeOffset: 1_000,
    nativeScrollRevision: 1,
    type: "NATIVE_SCROLL",
  });
  assert.equal(findEffect(transition.effects, "SCROLL_TO_END")?.requestId, 201);

  transition = applyNavigation(transition.state, {
    modelRevision: 2,
    nativeOffset: 1_400,
    nativeScrollRevision: 2,
    type: "NATIVE_SCROLL",
  });
  assert.equal(transition.state.status, "settled");
  assert.equal(transition.state.requestId, 201);
  assert.equal(findEffect(transition.effects, "TERMINAL")?.outcome, "settled");
});

test("旧末尾命令が未ackでも短い新モデルのoffset 0はonScrollなしのwatchdogで確定する", () => {
  let transition = applyNavigation(
    createResponseEndNavigationState({ maximumWatchdogs: 3 }),
    request({ requestId: 202 }),
  );
  assert.equal(findEffect(transition.effects, "SCROLL_TO_END")?.offset, 1_400);
  assert.equal(transition.state.awaitingNativeScrollRevision, 1);

  transition = applyNavigation(transition.state, { modelRevision: 2, type: "MODEL_CHANGED" });
  assert.equal(transition.state.requestId, 202);
  assert.equal(transition.state.awaitingNativeScrollRevision, null);

  transition = applyNavigation(transition.state, {
    geometry: geometry({ endOffset: 0, maximumOffset: 88 }),
    modelRevision: 2,
    nativeObservationFresh: false,
    nativeOffset: 0,
    nativeScrollRevision: 0,
    type: "LAYOUT_CHANGED",
  });
  assert.equal(findEffect(transition.effects, "SCROLL_TO_END")?.offset, 0);
  assert.equal(transition.state.awaitingNativeScrollRevision, 1);
  assert.equal(transition.state.nativeObservationFresh, false);

  transition = applyNavigation(transition.state, {
    modelRevision: 2,
    requestId: 202,
    type: "WATCHDOG",
  });
  assert.equal(transition.state.status, "settled");
  assert.equal(transition.state.nativeOffset, 0);
  assert.equal(transition.state.awaitingNativeScrollRevision, null);
  assert.equal(findEffect(transition.effects, "TERMINAL")?.outcome, "settled");
});

test("投稿レス観測から既読境界のモデル変更を挟み、同じ子要求の二度目のsettleで完了する", () => {
  let posted = applyPosted(createPostedResponseEndSessionState(), {
    currentResponseCount: 100,
    type: "post-accepted",
    url: threadUrl,
  }).state;
  let postedTransition = applyPosted(posted, {
    responseCount: 101,
    sessionId: 1,
    type: "response-observed",
    url: threadUrl,
  });
  posted = postedTransition.state;
  assert.equal(findEffect(postedTransition.effects, "request-content-end")?.sessionId, 1);

  posted = applyPosted(posted, { requestId: 301, sessionId: 1, type: "end-request-started" }).state;
  let navigationTransition = applyNavigation(
    createResponseEndNavigationState(),
    request({
      geometry: geometry({ endOffset: 1_000, maximumOffset: 1_088 }),
      modelRevision: 10,
      requestId: 301,
    }),
  );
  navigationTransition = applyNavigation(navigationTransition.state, {
    modelRevision: 10,
    nativeOffset: 1_000,
    nativeScrollRevision: 1,
    type: "NATIVE_SCROLL",
  });
  assert.equal(findEffect(navigationTransition.effects, "TERMINAL")?.outcome, "settled");

  postedTransition = applyPosted(posted, {
    readBoundaryResponseNumber: 100,
    requestId: 301,
    type: "child-settled",
  });
  posted = postedTransition.state;
  assert.equal(posted.session?.phase, "boundary");
  assert.equal(findEffect(postedTransition.effects, "set-read-boundary")?.responseCount, 101);

  postedTransition = applyPosted(posted, {
    responseCount: 101,
    sessionId: 1,
    type: "read-boundary-applied",
  });
  posted = postedTransition.state;
  assert.equal(posted.session?.phase, "following");
  assert.equal(posted.session?.endRequestId, 301);
  assert.deepEqual(postedTransition.effects, []);

  navigationTransition = applyNavigation(navigationTransition.state, {
    modelRevision: 11,
    type: "MODEL_CHANGED",
  });
  navigationTransition = applyNavigation(navigationTransition.state, {
    geometry: geometry({ endOffset: 1_036, maximumOffset: 1_124 }),
    modelRevision: 11,
    nativeObservationFresh: true,
    nativeOffset: 1_000,
    nativeScrollRevision: 1,
    type: "LAYOUT_CHANGED",
  });
  assert.equal(findEffect(navigationTransition.effects, "SCROLL_TO_END")?.requestId, 301);

  navigationTransition = applyNavigation(navigationTransition.state, {
    modelRevision: 11,
    nativeOffset: 1_036,
    nativeScrollRevision: 2,
    type: "NATIVE_SCROLL",
  });
  assert.equal(findEffect(navigationTransition.effects, "TERMINAL")?.outcome, "settled");
  assert.equal(navigationTransition.state.requestId, 301);

  postedTransition = applyPosted(posted, {
    readBoundaryResponseNumber: 101,
    requestId: 301,
    type: "child-settled",
  });
  assert.equal(postedTransition.state.session, null);
  assert.equal(isPostedResponseEndSessionLocked(postedTransition.state), false);
  assert.equal(findEffect(postedTransition.effects, "session-ended")?.outcome, "completed");
});

test("短いリストはoffset 0でonScrollを待たずsettleし、その位置から更新領域を引ける", () => {
  const pullGeometry = resolvePullUpResponseEndGeometry(
    measureResponseEndGeometry({
      correctionPending: false,
      footerHeight: 88,
      logicalCorrection: 0,
      nativeContentHeight: 688,
      responseContentHeight: 420,
      tailLayoutReady: true,
      viewportHeight: 600,
    }),
  );
  assert.deepEqual(pullGeometry, {
    maximumOffset: 88,
    offset: 0,
    pullUpReady: true,
    responseEndReachable: true,
  });

  const navigation = applyNavigation(
    createResponseEndNavigationState(),
    request({
      geometry: geometry({ endOffset: 0, maximumOffset: 88 }),
      nativeOffset: 0,
      requestId: 401,
    }),
  );
  assert.equal(navigation.state.status, "settled");
  assert.equal(navigation.state.nativeScrollRevision, 0);
  assert.equal(findEffect(navigation.effects, "SCROLL_TO_END"), undefined);

  const snapshot = { offset: 0, ready: pullGeometry.pullUpReady, revision: 1 };
  const gesture = observePullUpRefreshGesture(createPullUpRefreshGesture(), snapshot, 0);
  assert.equal(resolvePullUpRefreshRelease(gesture, snapshot, PULL_UP_REFRESH_DISTANCE).outcome, "refresh");
});

test("user dragは同じ投稿セッションを保護し、release後に新しい末尾要求へ引き継ぐ", () => {
  let posted = applyPosted(createPostedResponseEndSessionState(), {
    currentResponseCount: 100,
    type: "post-accepted",
    url: threadUrl,
  }).state;
  posted = applyPosted(posted, {
    responseCount: 101,
    sessionId: 1,
    type: "response-observed",
    url: threadUrl,
  }).state;
  posted = applyPosted(posted, { requestId: 501, sessionId: 1, type: "end-request-started" }).state;
  assert.equal(isPostedResponseEndSessionLocked(posted), true);

  const begun = applyPosted(posted, { type: "gesture-started" });
  posted = begun.state;
  assert.equal(findEffect(begun.effects, "interrupt-content-end")?.requestId, 501);

  let navigation = applyNavigation(createResponseEndNavigationState(), request({ requestId: 501 })).state;
  const interrupted = applyNavigation(navigation, {
    reason: "user-drag",
    requestId: 501,
    type: "USER_INTERRUPT",
  });
  navigation = interrupted.state;
  assert.equal(navigation.status, "interrupted");
  assert.equal(findEffect(interrupted.effects, "TERMINAL")?.reason, "user-drag");

  const postedInterrupted = applyPosted(posted, {
    reason: "user-drag",
    requestId: 501,
    type: "child-interrupted",
  });
  assert.equal(postedInterrupted.state.session?.phase, "observed");
  assert.equal(postedInterrupted.state.session?.endRequestId, null);
  assert.equal(isPostedResponseEndSessionLocked(postedInterrupted.state), true);
  const released = applyPosted(postedInterrupted.state, { type: "gesture-released" });
  assert.equal(findEffect(released.effects, "request-content-end")?.sessionId, 1);

  const staleWatchdog = applyNavigation(navigation, { modelRevision: 1, requestId: 501, type: "WATCHDOG" });
  assert.deepEqual(staleWatchdog.effects, []);
});

test("DAT待ちのdrag中に投稿レスが現れても指を離すまで子末尾要求を開始しない", () => {
  let posted = applyPosted(createPostedResponseEndSessionState(), {
    currentResponseCount: 100,
    type: "post-accepted",
    url: threadUrl,
  }).state;
  posted = applyPosted(posted, { type: "gesture-started" }).state;
  assert.equal(posted.gestureActive, true);

  const observed = applyPosted(posted, {
    responseCount: 101,
    sessionId: 1,
    type: "response-observed",
    url: threadUrl,
  });
  assert.equal(findEffect(observed.effects, "request-content-end"), undefined);
  assert.equal(observed.state.session?.phase, "observed");

  const released = applyPosted(observed.state, { type: "gesture-released" });
  assert.equal(released.state.gestureActive, false);
  assert.equal(findEffect(released.effects, "request-content-end")?.sessionId, 1);
});

test("末尾レイアウト未確定のまま末尾を通過したdragは更新せず末尾回復へ進む", () => {
  const navigation = applyNavigation(
    createResponseEndNavigationState(),
    request({ geometry: geometry({ layoutReady: false }), requestId: 601 }),
  );
  assert.equal(navigation.state.status, "seeking");
  assert.deepEqual(navigation.effects, []);

  const pendingSnapshot = { offset: 1_400, ready: false, revision: 8 };
  const gesture = observePullUpRefreshGesture(createPullUpRefreshGesture(), pendingSnapshot, 1_480);
  assert.deepEqual(gesture, { pendingResponseEnd: pendingSnapshot, responseEnd: null, startOffset: 0 });
  assert.deepEqual(resolvePullUpRefreshRelease(gesture, pendingSnapshot, 1_480), {
    baselineOffset: 1_400,
    outcome: "recover",
    revealDistance: 80,
  });
});
