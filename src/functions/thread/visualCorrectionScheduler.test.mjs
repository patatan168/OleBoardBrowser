import assert from "node:assert/strict";
import test from "node:test";
import { createVisualCorrectionScheduler } from "./visualCorrectionScheduler.ts";

function fixture() {
  let sequence = 0;
  const frames = new Map();
  const values = [];
  const scheduler = createVisualCorrectionScheduler({
    commit: (value) => values.push(value),
    requestFrame: (callback) => {
      frames.set(++sequence, callback);
      return sequence;
    },
    cancelFrame: (id) => frames.delete(id),
  });
  const flush = () => {
    for (let count = 0; frames.size; count++) {
      assert.ok(count < 100, "補正が収束すること");
      const [id, callback] = frames.entries().next().value;
      frames.delete(id);
      callback();
    }
  };
  return { scheduler, frames, values, flush };
}

test("連続予約は1フレームに集約し、最新の目標へ収束する", () => {
  const { scheduler, frames, values, flush } = fixture();
  scheduler.schedule(2);
  scheduler.schedule(-3);
  assert.equal(frames.size, 1);
  assert.equal(scheduler.value.current, 0);
  assert.equal(scheduler.target.current, -3);
  flush();
  assert.equal(scheduler.value.current, -3);
  assert.equal(values.at(-1), -3);
});

test("即時補正は保留フレームを取り消し、同じ呼出し内で反映する", () => {
  const { scheduler, frames, values, flush } = fixture();
  scheduler.schedule(2);
  scheduler.schedule(20, true);
  assert.equal(frames.size, 0);
  assert.equal(scheduler.value.current, 20);
  flush();
  assert.deepEqual(values, [20]);
});

test("破棄後は保留コールバックが表示を更新せず、再マウント時は再予約できる", () => {
  const { scheduler, frames, values, flush } = fixture();
  scheduler.schedule(2);
  scheduler.cancel();
  flush();
  assert.equal(frames.size, 0);
  assert.deepEqual(values, []);
  scheduler.schedule(2);
  flush();
  assert.equal(scheduler.value.current, 2);
});

test("同値は予約せず、非有限の補正は0へ正規化する", () => {
  const { scheduler, frames } = fixture();
  scheduler.schedule(0);
  assert.equal(frames.size, 0);
  scheduler.schedule(3, true);
  scheduler.schedule(Number.NaN, true);
  assert.equal(scheduler.value.current, 0);
  assert.equal(scheduler.target.current, 0);
});
