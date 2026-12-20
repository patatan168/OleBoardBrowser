import assert from "node:assert/strict";
import test from "node:test";
import { runThreadDatUpdateExclusive } from "./threadDatUpdateCoordinator.ts";

test("同じスレッドのDAT更新を直列化する", async () => {
  let releaseFirst;
  const order = [];
  const first = runThreadDatUpdateExclusive("thread-1", "foreground", async () => {
    order.push("first-start");
    await new Promise((resolve) => {
      releaseFirst = resolve;
    });
    order.push("first-end");
  });
  const second = runThreadDatUpdateExclusive("thread-1", "foreground", async () => {
    order.push("second");
  });

  await Promise.resolve();
  assert.deepEqual(order, ["first-start"]);
  releaseFirst();
  await Promise.all([first, second]);
  assert.deepEqual(order, ["first-start", "first-end", "second"]);
});

test("画面取得は実行中のバックグラウンド取得を中断して優先する", async () => {
  let backgroundAborted = false;
  const background = runThreadDatUpdateExclusive("thread-2", "background", async (signal) => {
    await new Promise((resolve) => {
      signal.addEventListener(
        "abort",
        () => {
          backgroundAborted = true;
          resolve();
        },
        { once: true },
      );
    });
  });
  const foreground = runThreadDatUpdateExclusive("thread-2", "foreground", async () => "foreground");

  assert.equal(await foreground, "foreground");
  await background;
  assert.equal(backgroundAborted, true);
});

test("異なるスレッドのDAT更新は並行して開始する", async () => {
  let started = 0;
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const requests = ["thread-3", "thread-4"].map((url) =>
    runThreadDatUpdateExclusive(url, "background", async () => {
      started += 1;
      await gate;
    }),
  );

  await Promise.resolve();
  assert.equal(started, 2);
  release();
  await Promise.all(requests);
});

test("呼び出し元へ結果を返した後も指定した保存処理の完了まで次の更新を待たせる", async () => {
  let releaseSave;
  let secondStarted = false;
  const save = new Promise((resolve) => {
    releaseSave = resolve;
  });
  const first = runThreadDatUpdateExclusive("thread-5", "foreground", async (_signal, holdUntil) => {
    holdUntil(save);
    return "render-ready";
  });
  assert.equal(await first, "render-ready");

  const second = runThreadDatUpdateExclusive("thread-5", "foreground", async () => {
    secondStarted = true;
  });
  await Promise.resolve();
  assert.equal(secondStarted, false);
  releaseSave();
  await second;
  assert.equal(secondStarted, true);
});

test("取得中に先行保存が失敗しても未処理の拒否を出さず残りの保存を待つ", async () => {
  const order = [];
  let release;
  const save = new Promise((resolve) => {
    release = resolve;
  });
  const first = runThreadDatUpdateExclusive("save-error", "foreground", async (_, holdUntil) => {
    holdUntil(Promise.reject(new Error("保存失敗")));
    holdUntil(save);
    await new Promise((resolve) => setImmediate(resolve));
    order.push("loaded");
  });
  const next = runThreadDatUpdateExclusive("save-error", "foreground", async () => order.push("next"));
  await first;
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(order, ["loaded"]);
  release();
  await next;
  assert.deepEqual(order, ["loaded", "next"]);
});
