import assert from "node:assert/strict";
import test from "node:test";
import {
  createScrollGestureLifecycleState,
  reduceScrollGestureLifecycle,
  SCROLL_GESTURE_IDLE_DELAY_MS,
} from "./scrollGestureLifecycle.ts";

const begin = (state = createScrollGestureLifecycleState(), overrides = {}) =>
  reduceScrollGestureLifecycle(state, {
    postedSessionId: 7,
    pullUpEnabled: true,
    offset: 0,
    type: "BEGIN",
    ...overrides,
  });

const apply = (state, event) => reduceScrollGestureLifecycle(state, event);

test("drag終了とmomentum通知が欠けても指の解放後に最新位置で一度だけ終了する", () => {
  let result = begin();
  result = apply(result.state, { offset: 88, type: "SCROLL" });
  assert.deepEqual(result.effects, []);
  result = apply(result.state, { type: "TOUCH_RELEASE" });
  assert.equal(result.state.releasePending, true);
  assert.equal(result.effects[1].type, "SCHEDULE_IDLE");
  const sequence = result.state.sequence;
  result = apply(result.state, { offset: 88, sequence, type: "IDLE_TIMEOUT" });
  assert.equal(result.effects.filter((effect) => effect.type === "FINISH").length, 1);
  assert.equal(result.effects[1].offset, 88);
  for (const event of [{ type: "TOUCH_RELEASE" }, { offset: 88, type: "DRAG_END" }]) {
    result = apply(result.state, event);
    assert.deepEqual(result.effects, []);
  }
});

test("指の解放後に慣性が始まったら停止まで更新を確定しない", () => {
  let result = apply(begin().state, { type: "TOUCH_RELEASE" });
  result = apply(result.state, { type: "MOMENTUM_BEGIN" });
  result = apply(result.state, { offset: 120, type: "SCROLL" });
  assert.equal(result.state.momentumActive, true);
  assert.equal(
    result.effects.some((effect) => effect.type === "FINISH"),
    false,
  );
  assert.deepEqual(apply(result.state, { type: "TOUCH_RELEASE" }).effects, []);
  result = apply(result.state, { offset: 140, type: "MOMENTUM_END" });
  assert.equal(result.effects[1].offset, 140);
});

test("スクロール開始のないタップ解放と旧世代の静止通知は更新を起こさない", () => {
  assert.deepEqual(apply(createScrollGestureLifecycleState(), { type: "TOUCH_RELEASE" }).effects, []);
  const released = apply(begin().state, { type: "TOUCH_RELEASE" });
  const next = begin(released.state);
  assert.deepEqual(
    apply(next.state, { type: "IDLE_TIMEOUT", offset: 88, sequence: released.state.sequence }).effects,
    [],
  );
});

const scheduledEffects = (sequence, fallbackOffset) => [
  { type: "CANCEL_TIMER" },
  {
    delayMs: SCROLL_GESTURE_IDLE_DELAY_MS,
    fallbackOffset,
    sequence,
    type: "SCHEDULE_IDLE",
  },
];

test("BEGINは前gestureのtimerを取消し、新しいsequenceと操作契約を保持する", () => {
  const first = begin();
  const second = begin(first.state, { postedSessionId: null, pullUpEnabled: false });

  assert.deepEqual(first.effects, [{ type: "CANCEL_TIMER" }]);
  assert.deepEqual(second.state, {
    active: true,
    lastOffset: 0,
    momentumActive: false,
    postedSessionId: null,
    pullUpEnabled: false,
    releasePending: false,
    sequence: 2,
    touchActive: false,
  });
  assert.deepEqual(second.effects, [{ type: "CANCEL_TIMER" }]);
});

test("drag終了だけidle判定を予約し、momentum開始後は停止通知までtimerを無効化する", () => {
  let result = begin();
  const sequence = result.state.sequence;
  result = apply(result.state, { offset: 100, type: "DRAG_END" });
  assert.deepEqual(result.effects, scheduledEffects(sequence, 100));
  result = apply(result.state, { type: "MOMENTUM_BEGIN" });
  assert.deepEqual(result.effects, [{ type: "CANCEL_TIMER" }]);
  result = apply(result.state, { offset: 130, type: "SCROLL" });
  assert.equal(result.state.lastOffset, 130);
  assert.equal(result.state.momentumActive, true);
  assert.equal(result.state.releasePending, true);
  assert.deepEqual(result.effects, [{ type: "CANCEL_TIMER" }]);
  assert.deepEqual(apply(result.state, { offset: 130, sequence, type: "IDLE_TIMEOUT" }).effects, []);
});

test("momentum終了と有効なidle timeoutは、platform別経路でも一度だけFINISHする", () => {
  const cases = [
    {
      events: [
        { offset: 100, type: "DRAG_END" },
        { type: "MOMENTUM_BEGIN" },
        { offset: 140, type: "SCROLL" },
        { offset: 160, type: "MOMENTUM_END" },
      ],
      name: "native momentum-end",
      offset: 160,
    },
    {
      events: [
        { offset: 100, type: "DRAG_END" },
        { offset: 120, type: "SCROLL" },
        { offset: 145, type: "SCROLL" },
        { offset: 145, sequence: 1, type: "IDLE_TIMEOUT" },
      ],
      name: "web idle-timeout",
      offset: 145,
    },
  ];

  for (const scenario of cases) {
    let result = begin();
    for (const event of scenario.events) result = apply(result.state, event);

    assert.equal(result.state.active, false, scenario.name);
    assert.deepEqual(
      result.effects,
      [
        { type: "CANCEL_TIMER" },
        {
          offset: scenario.offset,
          postedSessionId: 7,
          pullUpEnabled: true,
          type: "FINISH",
        },
      ],
      scenario.name,
    );

    const duplicate = apply(result.state, {
      offset: scenario.offset + 1,
      sequence: 1,
      type: "IDLE_TIMEOUT",
    });
    assert.strictEqual(duplicate.state, result.state, scenario.name);
    assert.deepEqual(duplicate.effects, [], scenario.name);
  }
});

test("drag終了通知が欠落してもmomentum開始をrelease待機として収束させる", () => {
  let result = begin();
  result = apply(result.state, { offset: 120, type: "SCROLL" });
  result = apply(result.state, { type: "MOMENTUM_BEGIN" });

  assert.equal(result.state.releasePending, true);
  assert.equal(result.state.momentumActive, true);
  assert.deepEqual(result.effects, [{ type: "CANCEL_TIMER" }]);

  result = apply(result.state, { offset: 180, type: "MOMENTUM_END" });
  assert.equal(result.state.active, false);
  assert.deepEqual(result.effects.at(-1), {
    offset: 180,
    postedSessionId: 7,
    pullUpEnabled: true,
    type: "FINISH",
  });
});

test("古いtimerとprogrammatic momentum通知は状態を変更しない", () => {
  const inactive = createScrollGestureLifecycleState();
  for (const event of [{ type: "MOMENTUM_BEGIN" }, { offset: 10, type: "MOMENTUM_END" }]) {
    const result = apply(inactive, event);
    assert.strictEqual(result.state, inactive);
    assert.deepEqual(result.effects, []);
  }

  let result = begin();
  result = apply(result.state, { offset: 100, type: "DRAG_END" });
  result = begin(result.state);
  result = apply(result.state, { offset: 200, type: "DRAG_END" });
  const stale = apply(result.state, { offset: 100, sequence: 1, type: "IDLE_TIMEOUT" });
  assert.strictEqual(stale.state, result.state);
  assert.deepEqual(stale.effects, []);
});

test("CANCELは指定された投稿sessionだけを取消し、誤ったIDでは継続する", () => {
  const active = begin().state;
  const cases = [
    {
      event: { expectedPostedSessionId: 8, type: "CANCEL" },
      expectedActive: true,
      expectedEffects: [],
      name: "mismatched",
    },
    {
      event: { expectedPostedSessionId: 7, type: "CANCEL" },
      expectedActive: false,
      expectedEffects: [{ type: "CANCEL_TIMER" }],
      name: "matched",
    },
    {
      event: { type: "CANCEL" },
      expectedActive: false,
      expectedEffects: [{ type: "CANCEL_TIMER" }],
      name: "unguarded",
    },
  ];

  for (const scenario of cases) {
    const result = apply(active, scenario.event);
    assert.equal(result.state.active, scenario.expectedActive, scenario.name);
    assert.deepEqual(result.effects, scenario.expectedEffects, scenario.name);
  }
});

test("finger保持中のSCROLLは位置だけを更新し、release用timerを開始しない", () => {
  const active = begin().state;
  const scrolled = apply(active, { offset: 42, type: "SCROLL" });
  assert.equal(scrolled.state.lastOffset, 42);
  assert.equal(scrolled.state.releasePending, false);
  assert.deepEqual(scrolled.effects, []);
});

test("非有限・負のoffsetはnative可動域として0へ正規化する", () => {
  const values = [Number.NaN, Number.POSITIVE_INFINITY, -20];
  for (const value of values) {
    let result = begin();
    result = apply(result.state, { offset: value, type: "DRAG_END" });
    assert.equal(result.state.lastOffset, 0);
    assert.deepEqual(result.effects, scheduledEffects(1, 0));
  }
});

test("慣性中に指を置き直したら旧停止通知を破棄し、保持中はFINISHしない", () => {
  let result = apply(begin().state, { offset: 100, type: "DRAG_END" });
  result = apply(result.state, { type: "MOMENTUM_BEGIN" });
  result = apply(result.state, { offset: 180, type: "SCROLL" });
  const oldSequence = result.state.sequence;
  result = apply(result.state, { type: "TOUCH_START" });
  assert.deepEqual(result.effects, [{ type: "CANCEL_TIMER" }]);
  assert.equal(result.state.touchActive, true);
  assert.equal(result.state.releasePending, false);
  for (const event of [
    { offset: 180, sequence: oldSequence, type: "IDLE_TIMEOUT" },
    { offset: 180, type: "MOMENTUM_END" },
    { type: "MOMENTUM_BEGIN" },
    { offset: 190, type: "SCROLL" },
  ]) {
    result = apply(result.state, event);
    assert.deepEqual(result.effects, []);
  }
  result = apply(result.state, { type: "TOUCH_RELEASE" });
  assert.equal(result.state.touchActive, false);
  assert.equal(result.effects.at(-1).fallbackOffset, 190);
  // 指を離してから届く旧タイマーも、新しい停止待ちを完了させない。
  assert.deepEqual(apply(result.state, { offset: 180, sequence: oldSequence, type: "IDLE_TIMEOUT" }).effects, []);
  result = apply(result.state, { offset: 190, sequence: result.state.sequence, type: "IDLE_TIMEOUT" });
  assert.equal(result.effects.at(-1).type, "FINISH");
  assert.equal(result.effects.at(-1).offset, 190);
});

test("スクロールのない接触も保持状態だけを記録し、タップではFINISHを起こさない", () => {
  const touched = apply(createScrollGestureLifecycleState(), { type: "TOUCH_START" });
  assert.equal(touched.state.touchActive, true);
  assert.equal(touched.state.active, false);
  const released = apply(touched.state, { type: "TOUCH_RELEASE" });
  assert.equal(released.state.touchActive, false);
  assert.deepEqual(released.effects, []);
});

test("引っ張りがキャンセルされたら投稿sessionを保持したまま、最新位置で一度だけ終了する", () => {
  const touched = apply(createScrollGestureLifecycleState(), { type: "TOUCH_START" });
  const scrolled = apply(begin(touched.state).state, { offset: 88, type: "SCROLL" });
  const cancelled = apply(scrolled.state, { type: "TOUCH_CANCEL" });

  assert.equal(cancelled.state.active, false);
  assert.equal(cancelled.state.touchActive, false);
  assert.deepEqual(cancelled.effects, [
    { type: "CANCEL_TIMER" },
    { cancelled: true, offset: 88, postedSessionId: 7, pullUpEnabled: true, type: "FINISH" },
  ]);
  for (const event of [
    { offset: 90, type: "DRAG_END" },
    { type: "TOUCH_RELEASE" },
    { offset: 90, type: "MOMENTUM_END" },
    { offset: 90, sequence: scrolled.state.sequence, type: "IDLE_TIMEOUT" },
  ]) {
    assert.deepEqual(apply(cancelled.state, event).effects, []);
  }
  const cancelledTap = apply(touched.state, { type: "TOUCH_CANCEL" });
  assert.equal(cancelledTap.state.touchActive, false);
  assert.deepEqual(cancelledTap.effects, []);
});
