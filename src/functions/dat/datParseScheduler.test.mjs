import assert from "node:assert/strict";
import test from "node:test";
import { getDatParseSchedulerStatus, runDatParseScheduled } from "./datParseScheduler.ts";

function deferred() {
  let resolve;
  const promise = new Promise((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
}

test("DAT解析は優先度が同じ場合に1件ずつ実行する", async () => {
  const gate = deferred();
  const order = [];
  const first = runDatParseScheduled("background", undefined, async () => {
    order.push("first-start");
    await gate.promise;
    order.push("first-end");
  });
  const second = runDatParseScheduled("background", undefined, async () => {
    order.push("second");
  });

  await Promise.resolve();
  assert.deepEqual(order, ["first-start"]);
  assert.deepEqual(getDatParseSchedulerStatus(), {
    activePriority: "background",
    pendingBackgroundCount: 1,
    pendingForegroundCount: 0,
  });
  gate.resolve();
  await Promise.all([first, second]);
  assert.deepEqual(order, ["first-start", "first-end", "second"]);
});

test("前面解析は実行中のバックグラウンド解析を中断し、その後に再開する", async () => {
  const firstStarted = deferred();
  const order = [];
  let attemptCount = 0;
  const background = runDatParseScheduled("background", undefined, async (signal) => {
    attemptCount += 1;
    order.push(`background-${attemptCount}`);
    if (attemptCount === 1) {
      firstStarted.resolve();
      await new Promise((_, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      });
    }
    return "background-result";
  });
  await firstStarted.promise;

  const foreground = runDatParseScheduled("foreground", undefined, async () => {
    order.push("foreground");
    return "foreground-result";
  });

  assert.equal(await foreground, "foreground-result");
  assert.equal(await background, "background-result");
  assert.deepEqual(order, ["background-1", "foreground", "background-2"]);
});

test("待機中に不要になった解析は開始しない", async () => {
  const gate = deferred();
  const first = runDatParseScheduled("foreground", undefined, async () => gate.promise);
  let queuedStarted = false;
  const controller = new AbortController();
  const queued = runDatParseScheduled("background", controller.signal, async () => {
    queuedStarted = true;
  });

  controller.abort();
  await assert.rejects(queued, { name: "AbortError" });
  assert.equal(queuedStarted, false);
  gate.resolve();
  await first;
});

test("実行中に呼び出し元が中断した解析を再試行しない", async () => {
  const controller = new AbortController();
  let attemptCount = 0;
  const request = runDatParseScheduled("background", controller.signal, async (signal) => {
    attemptCount += 1;
    await new Promise((_, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
  });

  await Promise.resolve();
  controller.abort();
  await assert.rejects(request, { name: "AbortError" });
  assert.equal(attemptCount, 1);
  assert.equal(getDatParseSchedulerStatus().activePriority, null);
});

test("予約直後の中断では解析を開始せず後続の前面要求へ進む", async () => {
  const controller = new AbortController();
  let calls = 0;
  const pending = runDatParseScheduled("foreground", controller.signal, async () => ++calls);
  controller.abort();
  const next = runDatParseScheduled("foreground", undefined, async () => "next");
  await assert.rejects(pending, { name: "AbortError" });
  assert.equal(await next, "next");
  assert.equal(calls, 0);
});

test("開始前に前面要求が割り込んだ背景解析は再開時の一度だけ実行する", async () => {
  const order = [];
  const background = runDatParseScheduled("background", undefined, async () => order.push("background"));
  const foreground = runDatParseScheduled("foreground", undefined, async () => order.push("foreground"));
  await Promise.all([background, foreground]);
  assert.deepEqual(order, ["foreground", "background"]);
});
