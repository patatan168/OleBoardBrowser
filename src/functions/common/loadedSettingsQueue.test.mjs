/** 初期値での上書き防止と、復元・遅延読込の優先順位を確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { createLoadedSettingsQueue } from "./loadedSettingsQueue.ts";

test("読み込みに失敗した初期値は保存しない。再読込後も利用者に再操作を求める", async () => {
  let fail = true;
  const writes = [],
    shown = [];
  const queue = createLoadedSettingsQueue(
    "default",
    async () => {
      if (fail) throw Error("read");
      return "saved";
    },
    async (value) => writes.push(value),
    (value) => shown.push(value),
  );
  await assert.rejects(queue.reload());
  await assert.rejects(queue.update("edited-default"), /保存していません/);
  assert.deepEqual(writes, []);
  fail = false;
  await assert.rejects(queue.update("edited-default"), /もう一度/);
  assert.equal(queue.getCurrent(), "saved");
  await queue.update("edited-saved");
  assert.deepEqual(writes, ["edited-saved"]);
});

test("復元の後に古い初期読み込みが完了しても復元値を維持する", async () => {
  let finish;
  const queue = createLoadedSettingsQueue(
    "default",
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
    async () => {},
    () => {},
  );
  const loading = queue.reload();
  queue.replace("restored");
  finish("old");
  await loading;
  assert.equal(queue.getCurrent(), "restored");
  await queue.update("new");
  assert.equal(queue.getCurrent(), "new");
});

test("復元後の読み戻しに失敗した設定は、古い表示のまま保存しない", async () => {
  let stored = "before";
  const writes = [];
  const queue = createLoadedSettingsQueue(
    "default",
    async () => stored,
    async (value) => writes.push(value),
    () => {},
  );
  await queue.reload();
  stored = "restored";
  queue.invalidate();
  await assert.rejects(queue.update("edit-before"), /もう一度/);
  assert.equal(queue.getCurrent(), "restored");
  assert.deepEqual(writes, []);
});

test("無効化後の再読込は進行中の旧読込を共有せず、古い完了で新しい要求を外さない", async () => {
  const reads = [];
  const queue = createLoadedSettingsQueue(
    "default",
    () => new Promise((resolve) => reads.push(resolve)),
    async () => {},
    () => {},
  );
  const first = queue.reload();
  queue.invalidate();
  const second = queue.reload();
  assert.notEqual(first, second);
  assert.equal(reads.length, 2);
  reads[0]("old");
  await first;
  assert.equal(queue.reload(), second);
  reads[1]("restored");
  await second;
  assert.equal(await queue.getLoaded(), "restored");
});

test("同期的な読込失敗もPromiseで通知し、保存せず再試行できる", async () => {
  let fail = true;
  const writes = [];
  const queue = createLoadedSettingsQueue(
    "default",
    () => {
      if (fail) throw Error("synchronous read");
      return Promise.resolve("saved");
    },
    async (value) => writes.push(value),
    () => {},
  );
  await assert.rejects(queue.reload(), /synchronous read/);
  fail = false;
  assert.equal(await queue.getLoaded(), "saved");
  assert.deepEqual(writes, []);
});

test("実値の取得中に無効化された場合は初期値を復元元として返さない", async () => {
  let finish;
  const queue = createLoadedSettingsQueue(
    "default",
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
    async () => {},
    () => {},
  );
  const read = queue.getLoaded();
  queue.invalidate();
  finish("obsolete");
  await assert.rejects(read, /読み込/);
});
