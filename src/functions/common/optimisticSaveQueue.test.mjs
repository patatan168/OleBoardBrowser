/** 保存順序と失敗時の表示復元を、任意に完了できる保存処理で検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { createOptimisticSaveQueue } from "./optimisticSaveQueue.ts";

function setup() {
  const writes = [];
  const published = [];
  const queue = createOptimisticSaveQueue(
    "saved",
    (value) => new Promise((resolve, reject) => writes.push({ value, resolve, reject })),
    (value) => published.push(value),
  );
  return { queue, writes, published };
}

test("表示は即時更新し、次の保存は先行処理の完了まで開始しない", async () => {
  const { queue, writes, published } = setup();
  const first = queue.update("first");
  const second = queue.update("second");
  assert.deepEqual(published, ["first", "second"]);
  await Promise.resolve();
  assert.deepEqual(
    writes.map((write) => write.value),
    ["first"],
  );
  writes[0].resolve();
  await first;
  await Promise.resolve();
  assert.deepEqual(
    writes.map((write) => write.value),
    ["first", "second"],
  );
  writes[1].resolve();
  await second;
  assert.equal(queue.getCurrent(), "second");
});

test("連続した保存失敗では未保存の直前値に戻さず、保存済みの値へ戻す", async () => {
  const { queue, writes, published } = setup();
  const first = assert.rejects(queue.update("first"), /失敗/);
  const second = assert.rejects(queue.update("second"), /失敗/);
  await Promise.resolve();
  writes[0].reject(new Error("失敗"));
  await first;
  assert.equal(queue.getCurrent(), "second");
  writes[1].reject(new Error("失敗"));
  await second;
  assert.deepEqual(published, ["first", "second", "saved"]);
  assert.equal(queue.getCurrent(), "saved");
});

test("後続の失敗時は直前に保存成功した値を復元する", async () => {
  const { queue, writes } = setup();
  const first = queue.update("first");
  const second = assert.rejects(queue.update("second"));
  await Promise.resolve();
  writes[0].resolve();
  await first;
  await Promise.resolve();
  writes[1].reject(new Error("失敗"));
  await second;
  assert.equal(queue.getCurrent(), "first");
});

test("同じ値を再度指定しても、古い保存失敗で新しい操作を巻き戻さない", async () => {
  const { queue, writes, published } = setup();
  const first = assert.rejects(queue.update("same"));
  const second = queue.update("same");
  await Promise.resolve();
  writes[0].reject(new Error("失敗"));
  await first;
  assert.deepEqual(published, ["same", "same"]);
  writes[1].resolve();
  await second;
});

test("初期読み込みは操作済みの値を上書きしない", async () => {
  const { queue, writes } = setup();
  queue.initialize("loaded");
  const saved = queue.update("edited");
  queue.initialize("stale");
  assert.equal(queue.getCurrent(), "edited");
  await Promise.resolve();
  writes[0].resolve();
  await saved;
});

test("保存失敗後も待機と次の保存ができ、復元した値を新しい基準にできる", async () => {
  const { queue, writes } = setup();
  const rejected = assert.rejects(queue.update("first"));
  let settled = false;
  const waiting = queue.waitForPending().then(() => {
    settled = true;
  });
  await Promise.resolve();
  assert.equal(settled, false);
  writes[0].reject(new Error("失敗"));
  await rejected;
  await waiting;
  queue.replace("imported");
  const next = assert.rejects(queue.update("next"));
  await Promise.resolve();
  writes[1].reject(new Error("失敗"));
  await next;
  assert.equal(queue.getCurrent(), "imported");
});

test("保存関数の同期例外も復元し、次の操作を妨げない", async () => {
  const queue = createOptimisticSaveQueue(
    "saved",
    () => {
      throw new Error("同期失敗");
    },
    () => {},
  );
  await assert.rejects(queue.update("next"), /同期失敗/);
  await queue.waitForPending();
  assert.equal(queue.getCurrent(), "saved");
});

test("置換前に開始した保存が遅れて成功しても、次の失敗時には置換値へ戻す", async () => {
  const { queue, writes } = setup();
  const old = queue.update("old");
  await Promise.resolve();
  queue.replace("restored");
  writes[0].resolve();
  await old;
  const next = assert.rejects(queue.update("next"));
  await Promise.resolve();
  writes[1].reject(new Error("失敗"));
  await next;
  assert.equal(queue.getCurrent(), "restored");
});
