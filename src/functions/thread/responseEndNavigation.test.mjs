import assert from "node:assert/strict";
import test from "node:test";
import {
  createResponseEndNavigationState,
  reduceResponseEndNavigation,
  resolveResponseEndGeometry,
} from "./responseEndNavigation.ts";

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
  modelRevision: 7,
  nativeObservationFresh: true,
  nativeOffset: 0,
  nativeScrollRevision: 0,
  owner: "posted-response",
  requestId: 41,
  type: "REQUEST",
  ...overrides,
});

const apply = (state, event) => reduceResponseEndNavigation(state, event);

test("pullUpReadyは共通の1px許容内で末尾と64px更新領域の双方へ到達できる場合だけ成立する", () => {
  const cases = [
    ["ちょうど64px", geometry({ footerHeight: 64, maximumOffset: 1_464 }), true],
    ["native可動域が1px以内で不足", geometry({ footerHeight: 64, maximumOffset: 1_463 }), true],
    ["native可動域が1pxを超えて不足", geometry({ footerHeight: 64, maximumOffset: 1_462.999 }), false],
    ["footerが1px以内で不足", geometry({ footerHeight: 63, maximumOffset: 1_464 }), true],
    ["footerが1pxを超えて不足", geometry({ footerHeight: 62.999, maximumOffset: 1_464 }), false],
    ["末尾未実測", geometry({ layoutReady: false }), false],
    ["補正中", geometry({ correctionPending: true }), false],
    ["短いスレッド", geometry({ endOffset: 0, footerHeight: 64, maximumOffset: 64 }), true],
  ];
  for (const [name, input, expected] of cases) {
    assert.equal(resolveResponseEndGeometry(input).pullUpReady, expected, name);
  }
});

test("footerがなくてもレス末尾へ到達可能なら末尾追従はsettledになる", () => {
  const withoutFooter = geometry({ endOffset: 0, footerHeight: 0, maximumOffset: 0 });
  const resolved = resolveResponseEndGeometry(withoutFooter);
  assert.equal(resolved.endReachable, true);
  assert.equal(resolved.pullUpReady, false);
  const result = apply(createResponseEndNavigationState(), request({ geometry: withoutFooter }));
  assert.equal(result.state.status, "settled");
  assert.equal(result.effects[0].outcome, "settled");
});

test("現在位置が末尾ならscrollToとonScrollなしでsettledになる", () => {
  const result = apply(createResponseEndNavigationState(), request({ geometry: geometry({ endOffset: 0 }) }));
  assert.equal(result.state.status, "settled");
  assert.deepEqual(result.effects, [
    {
      modelRevision: 7,
      outcome: "settled",
      owner: "posted-response",
      requestId: 41,
      type: "TERMINAL",
    },
  ]);
});

test("scrollTo後はnative応答を確認してからsettledになる", () => {
  const started = apply(createResponseEndNavigationState(), request());
  assert.equal(started.state.status, "seeking");
  assert.equal(started.state.awaitingNativeScrollRevision, 1);
  assert.equal(started.effects[0].type, "SCROLL_TO_END");

  const settled = apply(started.state, {
    modelRevision: 7,
    nativeOffset: 1_400,
    nativeScrollRevision: 1,
    type: "NATIVE_SCROLL",
  });
  assert.equal(settled.state.status, "settled");
  assert.equal(settled.effects[0].type, "TERMINAL");
  assert.equal(settled.effects[0].outcome, "settled");
});

test("未ackの旧scrollToがある場合は新要求の座標が一致しても即settledにしない", () => {
  const old = apply(createResponseEndNavigationState(), request()).state;
  const replacement = apply(
    old,
    request({
      geometry: geometry({ endOffset: 0 }),
      nativeObservationFresh: false,
      nativeOffset: 0,
      owner: "latest-jump",
      requestId: 42,
    }),
  );
  assert.equal(replacement.state.status, "seeking");
  assert.equal(replacement.state.awaitingNativeScrollRevision, 1);
  assert.deepEqual(
    replacement.effects.map((effect) => [effect.type, effect.type === "TERMINAL" ? effect.outcome : null]),
    [
      ["TERMINAL", "interrupted"],
      ["SCROLL_TO_END", null],
    ],
  );
});

test("旧未ack命令を0px命令で置き換えた場合はwatchdog境界でno-op到達を確定する", () => {
  const old = apply(createResponseEndNavigationState(), request()).state;
  const replacement = apply(
    old,
    request({
      geometry: geometry({ endOffset: 0, maximumOffset: 88 }),
      nativeObservationFresh: false,
      nativeOffset: 0,
      owner: "latest-jump",
      requestId: 42,
    }),
  );
  assert.equal(replacement.state.status, "seeking");

  const barrier = apply(replacement.state, { modelRevision: 7, requestId: 42, type: "WATCHDOG" });
  assert.equal(barrier.state.status, "settled");
  assert.equal(barrier.state.nativeObservationFresh, true);
  assert.equal(barrier.state.awaitingNativeScrollRevision, null);
  assert.deepEqual(barrier.effects, [
    {
      modelRevision: 7,
      outcome: "settled",
      owner: "latest-jump",
      requestId: 42,
      type: "TERMINAL",
    },
  ]);
});

test("短い一覧の0pxはモデル変更後に最新命令のwatchdog境界で確定する", () => {
  const first = apply(createResponseEndNavigationState(), request({ geometry: geometry({ endOffset: 0 }) }));
  const changed = apply(first.state, { modelRevision: 8, type: "MODEL_CHANGED" });
  const laidOut = apply(changed.state, {
    geometry: geometry({ endOffset: 0, maximumOffset: 64 }),
    modelRevision: 8,
    nativeObservationFresh: false,
    nativeOffset: 0,
    nativeScrollRevision: 0,
    type: "LAYOUT_CHANGED",
  });
  assert.equal(laidOut.state.status, "seeking");
  assert.equal(laidOut.effects[0].type, "SCROLL_TO_END");
  const settled = apply(laidOut.state, { modelRevision: 8, requestId: 41, type: "WATCHDOG" });
  assert.equal(settled.state.status, "settled");
  assert.equal(settled.effects[0].outcome, "settled");
});

test("settled要求はモデル変更後も同じowner/requestIdで再追従する", () => {
  let current = apply(createResponseEndNavigationState(), request({ geometry: geometry({ endOffset: 0 }) })).state;
  const changed = apply(current, { modelRevision: 8, type: "MODEL_CHANGED" });
  assert.equal(changed.state.status, "seeking");
  assert.equal(changed.state.owner, "posted-response");
  assert.equal(changed.state.requestId, 41);
  assert.deepEqual(changed.effects, []);

  const laidOut = apply(changed.state, {
    geometry: geometry({ endOffset: 1_500, maximumOffset: 1_588 }),
    modelRevision: 8,
    nativeObservationFresh: false,
    nativeOffset: 0,
    nativeScrollRevision: 0,
    type: "LAYOUT_CHANGED",
  });
  assert.equal(laidOut.effects[0].type, "SCROLL_TO_END");
  current = apply(laidOut.state, {
    modelRevision: 8,
    nativeOffset: 1_500,
    nativeScrollRevision: 1,
    type: "NATIVE_SCROLL",
  }).state;
  assert.equal(current.status, "settled");
  assert.equal(current.requestId, 41);
});

test("セル高の無効化時点で旧settledを同期的にseekingへ戻す", () => {
  const settled = apply(
    createResponseEndNavigationState(),
    request({ geometry: geometry({ endOffset: 0 }), requestId: 44 }),
  );
  const invalidated = apply(settled.state, { modelRevision: 7, type: "LAYOUT_INVALIDATED" });
  assert.equal(invalidated.state.status, "seeking");
  assert.equal(invalidated.state.geometry, null);
  assert.equal(invalidated.state.requestId, 44);
  assert.equal(invalidated.state.targetRevision, settled.state.targetRevision + 1);
  assert.deepEqual(invalidated.effects, []);

  const remeasured = apply(invalidated.state, {
    geometry: geometry({ endOffset: 0 }),
    modelRevision: 7,
    nativeObservationFresh: true,
    nativeOffset: 0,
    nativeScrollRevision: 0,
    type: "LAYOUT_CHANGED",
  });
  assert.equal(remeasured.state.status, "settled");
  assert.equal(remeasured.effects[0].outcome, "settled");
});

test("末尾ターゲット世代が変わった後は旧settled snapshotを無効化し、新世代のsettledだけを採用する", () => {
  let transition = apply(
    createResponseEndNavigationState(),
    request({ geometry: geometry({ endOffset: 0 }), requestId: 43 }),
  );
  assert.equal(transition.state.status, "settled");
  assert.equal(transition.state.targetRevision, 1);
  const savedSnapshot = {
    requestId: transition.state.requestId,
    status: transition.state.status,
    targetRevision: transition.state.targetRevision,
  };

  transition = apply(transition.state, {
    geometry: geometry({ endOffset: 100, maximumOffset: 188 }),
    modelRevision: 7,
    nativeObservationFresh: true,
    nativeOffset: 0,
    nativeScrollRevision: 0,
    type: "LAYOUT_CHANGED",
  });
  assert.equal(transition.state.status, "seeking");
  assert.equal(transition.state.requestId, 43);
  assert.equal(transition.state.targetRevision, 2);
  assert.equal(
    savedSnapshot.requestId === transition.state.requestId &&
      savedSnapshot.targetRevision === transition.state.targetRevision &&
      transition.state.status === "settled",
    false,
  );

  transition = apply(transition.state, {
    modelRevision: 7,
    nativeOffset: 100,
    nativeScrollRevision: 1,
    type: "NATIVE_SCROLL",
  });
  assert.equal(transition.state.status, "settled");
  assert.equal(transition.state.targetRevision, 2);
  assert.equal(
    transition.state.requestId === 43 && transition.state.targetRevision === 2 && transition.state.status === "settled",
    true,
  );
});

test("新しいREQUESTはsettled中の旧要求にもinterruptedを通知して置き換える", () => {
  const old = apply(createResponseEndNavigationState(), request({ geometry: geometry({ endOffset: 0 }) })).state;
  const next = apply(old, request({ geometry: geometry({ endOffset: 0 }), owner: "latest-jump", requestId: 42 }));
  assert.deepEqual(
    next.effects.map((effect) => [effect.type, effect.type === "TERMINAL" ? effect.outcome : null, effect.requestId]),
    [
      ["TERMINAL", "interrupted", 41],
      ["TERMINAL", "settled", 42],
    ],
  );
});

test("USER_INTERRUPTは要求を確実にinterruptedで終了する", () => {
  const started = apply(createResponseEndNavigationState(), request());
  const result = apply(started.state, { reason: "user-drag", requestId: 41, type: "USER_INTERRUPT" });
  assert.equal(result.state.status, "interrupted");
  assert.equal(result.effects[0].outcome, "interrupted");
  assert.equal(result.effects[0].reason, "user-drag");
  assert.deepEqual(apply(result.state, { reason: "user-drag", requestId: 41, type: "USER_INTERRUPT" }).effects, []);
});

test("未ack命令中のdrag開始は再送せず、interruptedだけを通知する", () => {
  const started = apply(createResponseEndNavigationState(), request());
  const interrupted = apply(started.state, {
    reason: "user-drag",
    requestId: 41,
    type: "USER_INTERRUPT",
  });
  assert.deepEqual(interrupted.effects, [
    {
      modelRevision: 7,
      outcome: "interrupted",
      owner: "posted-response",
      reason: "user-drag",
      requestId: 41,
      type: "TERMINAL",
    },
  ]);
  const observed = apply(interrupted.state, {
    modelRevision: 7,
    nativeOffset: 300,
    nativeScrollRevision: 1,
    type: "NATIVE_SCROLL",
  });
  assert.deepEqual(observed.effects, []);
  assert.equal(observed.state.status, "interrupted");
});

test("古いモデル・native世代のイベントは現在要求を変更しない", () => {
  const started = apply(createResponseEndNavigationState(), request());
  const staleEvents = [
    { modelRevision: 6, type: "MODEL_CHANGED" },
    {
      geometry: geometry({ endOffset: 0 }),
      modelRevision: 6,
      nativeObservationFresh: true,
      nativeOffset: 0,
      nativeScrollRevision: 0,
      type: "LAYOUT_CHANGED",
    },
    { modelRevision: 6, nativeOffset: 1_400, nativeScrollRevision: 1, type: "NATIVE_SCROLL" },
  ];
  for (const event of staleEvents) {
    const result = apply(started.state, event);
    assert.strictEqual(result.state, started.state);
    assert.deepEqual(result.effects, []);
  }
});

test("レイアウト未確定でもWATCHDOG上限でstalledになり無限待機しない", () => {
  let current = apply(
    createResponseEndNavigationState({ maximumWatchdogs: 3 }),
    request({ geometry: geometry({ layoutReady: false }) }),
  ).state;
  const outcomes = [];
  for (let index = 0; index < 5; index += 1) {
    const result = apply(current, { modelRevision: 7, requestId: 41, type: "WATCHDOG" });
    current = result.state;
    outcomes.push(...result.effects.filter((effect) => effect.type === "TERMINAL").map((effect) => effect.outcome));
  }
  assert.equal(current.status, "stalled");
  assert.deepEqual(outcomes, ["stalled"]);
});

test("scrollToのnative応答が欠落しても再送回数とWATCHDOG回数の双方が有限である", () => {
  let current = apply(
    createResponseEndNavigationState({ maximumScrollAttempts: 2, maximumWatchdogs: 5 }),
    request(),
  ).state;
  const effects = [];
  for (let index = 0; index < 8; index += 1) {
    const result = apply(current, { modelRevision: 7, requestId: 41, type: "WATCHDOG" });
    current = result.state;
    effects.push(...result.effects);
  }
  assert.equal(current.status, "stalled");
  assert.equal(effects.filter((effect) => effect.type === "SCROLL_TO_END").length, 1);
  assert.equal(effects.filter((effect) => effect.type === "TERMINAL" && effect.outcome === "stalled").length, 1);
});

test("全ownerが同じライフサイクル契約を利用できる", () => {
  const owners = [
    "initial-restore",
    "posted-response",
    "latest-jump",
    "scrollbar",
    "pull-up-recovery",
    "refresh-latest",
  ];
  for (const [index, owner] of owners.entries()) {
    const result = apply(
      createResponseEndNavigationState(),
      request({ geometry: geometry({ endOffset: 0 }), owner, requestId: index + 1 }),
    );
    assert.equal(result.state.owner, owner);
    assert.equal(result.state.status, "settled");
    assert.equal(result.effects[0].owner, owner);
  }
});
