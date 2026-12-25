import assert from "node:assert/strict";
import test from "node:test";
import { createFastMediaPreparation } from "./fastMediaPreparation.ts";

test("高速から減速した時点で画像の処理を再開し、スクロール通知が続いても待たせない", () => {
  let id = 0;
  let elapsed = 0;
  const timers = new Map();
  const states = [];
  const scheduler = createFastMediaPreparation({
    now: () => elapsed,
    schedule: (callback, delay) => {
      timers.set(++id, { callback, delay });
      return id;
    },
    cancel: (key) => timers.delete(key),
    commit: (deferred) => states.push(deferred),
  });
  scheduler.observe(0.2);
  scheduler.observe(3.9);
  assert.equal(timers.size, 0);
  scheduler.observe(20);
  const firstTimer = timers.get(id);
  assert.equal(firstTimer.delay, 80);
  elapsed = 50;
  scheduler.observe(-40);
  assert.equal(timers.size, 1);
  assert.equal(id, 1, "継続中の速度観測ではタイマーを作り直さない");
  elapsed = 80;
  timers.delete(id);
  firstTimer.callback();
  assert.equal(timers.get(id).delay, 50);
  assert.deepEqual(states, [true]);
  const beforeSlowing = timers.get(id);
  scheduler.observe(3.9);
  assert.equal(timers.size, 0);
  scheduler.observe(1.2);
  beforeSlowing.callback();
  assert.deepEqual(states, [true, false]);
  scheduler.observe(-4);
  assert.deepEqual(states, [true, false, true]);
  elapsed = 160;
  timers.get(id).callback();
  assert.deepEqual(states, [true, false, true, false]);
});

test("画面破棄後の古いタイマーは画像開始を通知せず、次の観測は新しい世代で終了する", () => {
  let pending;
  let elapsed = 0;
  const states = [];
  const scheduler = createFastMediaPreparation({
    now: () => elapsed,
    schedule: (callback) => {
      pending = callback;
      return 1;
    },
    cancel: () => {},
    commit: (value) => states.push(value),
  });
  scheduler.observe(5);
  const obsolete = pending;
  scheduler.cancel();
  obsolete();
  assert.deepEqual(states, [true]);
  scheduler.observe(5);
  elapsed = 80;
  pending();
  assert.deepEqual(states, [true, false]);
});

test("初回のつまみ移動で速度が未確定でも、画面を飛び越えたら減速か静止まで待つ", () => {
  const states = [];
  let time = 0;
  let pending;
  const scheduler = createFastMediaPreparation({
    now: () => time,
    schedule: (callback, delay) => {
      pending = { callback, delay };
      return 1;
    },
    cancel: () => {
      pending = undefined;
    },
    commit: (value) => states.push(value),
  });
  scheduler.observe(0);
  assert.deepEqual(states, []);
  scheduler.observe(0, true);
  assert.deepEqual(states, [true]);
  assert.equal(pending.delay, 120);
  time = 90;
  scheduler.observe(0, true);
  time = 120;
  pending.callback();
  assert.equal(pending.delay, 90);
  assert.deepEqual(states, [true]);
  time = 210;
  pending.callback();
  assert.deepEqual(states, [true, false]);
  scheduler.observe(0, true);
  scheduler.observe(-1);
  assert.deepEqual(states, [true, false, true, false]);
  assert.equal(pending, undefined);
});

test("画面を飛び越えた直後の高速移動では、短い静止期限へ戻して古い通知を無視する", () => {
  let time = 0;
  const timers = [];
  const states = [];
  const scheduler = createFastMediaPreparation({
    now: () => time,
    schedule: (callback, delay) => timers.push({ callback, delay }),
    cancel: (id) => assert.equal(id, 1),
    commit: (value) => states.push(value),
  });
  scheduler.observe(0, true);
  time = 10;
  scheduler.observe(5);
  assert.deepEqual(
    timers.map(({ delay }) => delay),
    [120, 80],
  );
  time = 90;
  timers[1].callback();
  assert.deepEqual(states, [true, false]);
  time = 120;
  timers[0].callback();
  assert.deepEqual(states, [true, false]);
});
