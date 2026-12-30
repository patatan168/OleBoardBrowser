/** 同一リストの長文追加がフレーム予算を共有し、反転・破棄に追従することを検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { createResponseBodyFrameScheduler, resolveResponseBodyTaskPriority } from "./responseBodyFrameScheduler.ts";

function harness(priority = () => [0, 0]) {
  const frames = new Map();
  let id = 0;
  const scheduler = createResponseBodyFrameScheduler({
    requestFrame: (fn) => {
      frames.set(++id, fn);
      return id;
    },
    cancelFrame: (key) => frames.delete(key),
    getPriority: priority,
    maximumTasks: 4,
  });
  return {
    scheduler,
    frames,
    flush(timestamp = 0) {
      for (const [key, fn] of [...frames]) {
        frames.delete(key);
        fn(timestamp);
      }
    },
  };
}

test("長文20件の追加を共有4件へ制限し、同じ優先度では待ち順に進める", () => {
  const h = harness();
  const calls = [];
  for (let i = 0; i < 20; i++) h.scheduler.enqueue(String(i), () => calls.push(i));
  assert.equal(h.frames.size, 1);
  h.flush();
  assert.deepEqual(calls, [0, 1, 2, 3]);
  for (let i = 0; i < 4; i++) h.flush();
  assert.deepEqual(
    calls,
    Array.from({ length: 20 }, (_, i) => i),
  );
  assert.equal(h.frames.size, 0);
});

test("反転後は実行時点の可視・進行方向を優先し、再予約は次フレームへ送る", () => {
  let target = "old";
  const h = harness((key) => (key === target ? [0, 0] : [1, 0]));
  const calls = [];
  h.scheduler.enqueue("old", () => calls.push("old"));
  h.scheduler.enqueue("new", () => {
    calls.push("new");
    h.scheduler.enqueue("new", () => calls.push("next"));
  });
  target = "new";
  h.flush();
  assert.deepEqual(calls, ["new", "old"]);
  h.flush();
  assert.deepEqual(calls, ["new", "old", "next"]);
});

test("境界と反転を論理位置で判定し、遠い進行方向も後方より優先する", () => {
  assert.deepEqual(resolveResponseBodyTaskPriority(90, 110, 100, 200, 2), [0, 0]);
  assert.deepEqual(resolveResponseBodyTaskPriority(0, 100, 100, 200, 2), [2, 0]);
  assert.deepEqual(resolveResponseBodyTaskPriority(300, 400, 100, 200, 2), [1, 0]);
  assert.deepEqual(resolveResponseBodyTaskPriority(0, 50, 100, 200, -2), [1, 50]);
  assert.deepEqual(resolveResponseBodyTaskPriority(310, 400, 100, 200, -2), [2, 10]);
  const h = harness((key) => (key === "ahead" ? [1, 1_000_000] : [2, 1]));
  const calls = [];
  h.scheduler.enqueue("behind", () => calls.push("behind"));
  h.scheduler.enqueue("ahead", () => calls.push("ahead"));
  h.flush();
  assert.deepEqual(calls, ["ahead", "behind"]);
});

test("cleanupは同フレームの選択済み処理も止め、破棄後は旧本文を更新しない", () => {
  const h = harness();
  const calls = [];
  let cancel;
  h.scheduler.enqueue("first", () => {
    cancel();
    calls.push("first");
  });
  cancel = h.scheduler.enqueue("removed", () => calls.push("removed"));
  h.flush();
  assert.deepEqual(calls, ["first"]);
  h.scheduler.enqueue("old", () => calls.push("old"));
  h.scheduler.dispose();
  assert.equal(h.frames.size, 0);
  h.flush();
  assert.deepEqual(calls, ["first"]);
  h.scheduler.enqueue("remounted", () => calls.push("remounted"));
  h.flush();
  assert.deepEqual(calls, ["first", "remounted"]);
});

test("本文追加の例外は呼び出し元に伝え、未実行の予約は次フレームで再開する", () => {
  const h = harness();
  const calls = [];
  h.scheduler.enqueue("broken", () => {
    throw new Error("render");
  });
  h.scheduler.enqueue("next", () => calls.push("next"));
  assert.throws(() => h.flush(), /render/);
  h.flush();
  assert.deepEqual(calls, ["next"]);
  assert.equal(h.frames.size, 0);
});

test("後から届いた可視本文を優先し、同距離で上限をまたぐ処理は登録順に残す", () => {
  const priorities = [
    [2, 4],
    [1, 8],
    [1, 4],
    [1, 4],
    [1, 4],
    [0, 0],
    [0, 0],
  ];
  const h = harness((key) => priorities[Number(key)]);
  const calls = [];
  for (let i = 0; i < priorities.length; i++) h.scheduler.enqueue(String(i), () => calls.push(i));
  h.flush();
  assert.deepEqual(calls, [5, 6, 2, 3]);
  h.flush();
  assert.deepEqual(calls, [5, 6, 2, 3, 4, 1, 0]);
});

test("遅いフレームでは可視本文を優先し、回復時と待機明けに先読み予算を戻す", () => {
  const h = harness((key) => (key.startsWith("visible") ? [0, 0] : [1, 1]));
  const calls = [];
  const enqueue = (key) => h.scheduler.enqueue(key, () => calls.push(key));
  for (let i = 0; i < 9; i++) enqueue(String(i));
  h.flush(0);
  enqueue("visibleA");
  enqueue("visibleB");
  h.flush(34);
  assert.deepEqual(calls, ["0", "1", "2", "3", "visibleA", "visibleB"]);
  h.flush(68);
  assert.equal(calls.at(-1), "4");
  h.flush(84);
  assert.deepEqual(calls.slice(-4), ["5", "6", "7", "8"]);
  enqueue("next1");
  enqueue("next2");
  h.flush(1200);
  assert.deepEqual(calls.slice(-2), ["next1", "next2"]);
  assert.equal(h.frames.size, 0);
});
