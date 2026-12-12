/** 保存前の読込確認、保存失敗後の再同期、復元と古い編集の競合を確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { createConfirmedSettingsQueue } from "./confirmedSettingsQueue.ts";

const deferred = () => {
  let resolve;
  const promise = new Promise((r) => {
    resolve = r;
  });
  return { promise, resolve };
};
function fixture() {
  const state = { stored: "saved", failRead: false, failSave: false, writes: [], shown: [] };
  const queue = createConfirmedSettingsQueue(
    "default",
    async () => {
      if (state.failRead) throw Error("read");
      return state.stored;
    },
    async (value) => {
      state.writes.push(value);
      if (state.failSave) throw Error("write");
      state.stored = value.trim();
      return state.stored;
    },
    (v) => state.shown.push(v),
  );
  return { state, queue };
}
test("読込不能時は初期値由来の編集を書かず、復旧後も再操作を求める", async () => {
  const { state, queue } = fixture();
  state.failRead = true;
  await assert.rejects(queue.reload());
  await assert.rejects(queue.update("bad"), /保存していません/);
  assert.deepEqual(state.writes, []);
  state.failRead = false;
  await assert.rejects(queue.update("bad"), /もう一度/);
  assert.equal(queue.getCurrent(), "saved");
  await queue.update(" new ");
  assert.equal(queue.getCurrent(), "new");
  assert.deepEqual(state.writes, [" new "]);
});
test("保存成功までは公開せず、失敗後は実値を読み直す", async () => {
  const { state, queue } = fixture();
  await queue.reload();
  state.failSave = true;
  await assert.rejects(queue.update("new"), /write/);
  assert.equal(queue.getCurrent(), "saved");
  assert.ok(!state.shown.includes("new"));
});
test("部分保存後に実値も読めないときは、後続の保存を止める", async () => {
  const { state, queue } = fixture();
  await queue.reload();
  state.failSave = true;
  state.failRead = true;
  await assert.rejects(queue.update("first"));
  await assert.rejects(queue.update("second"), /保存していません/);
  assert.deepEqual(state.writes, ["first"]);
});
test("復元後に古い初期読込が完了しても、復元値を採用し続ける", async () => {
  const pending = deferred();
  const queue = createConfirmedSettingsQueue(
    "default",
    () => pending.promise,
    async (v) => v,
    () => {},
  );
  const task = queue.reload();
  await Promise.resolve();
  queue.replace("restored");
  pending.resolve("old");
  await task;
  assert.equal(await queue.getLoaded(), "restored");
});
test("保存処理を順序付け、待機で両方の確定値を得る", async () => {
  const pending = deferred(),
    started = deferred(),
    writes = [];
  const queue = createConfirmedSettingsQueue(
    "default",
    async () => "saved",
    async (v) => {
      writes.push(v);
      if (v === "first") {
        started.resolve();
        await pending.promise;
      }
      return v;
    },
    () => {},
  );
  await queue.reload();
  const first = queue.update("first");
  const second = queue.update("second");
  await started.promise;
  assert.deepEqual(writes, ["first"]);
  pending.resolve();
  await queue.waitForPending();
  await first;
  await second;
  assert.deepEqual(writes, ["first", "second"]);
  assert.equal(queue.getCurrent(), "second");
});
test("復元前の値で作られた待機中の編集は保存しない", async () => {
  const { queue, state } = fixture();
  await queue.reload();
  const task = queue.update("old-edit");
  queue.replace("restored");
  await assert.rejects(task, /もう一度/);
  assert.deepEqual(state.writes, []);
  assert.equal(queue.getCurrent(), "restored");
});
test("保存失敗後の読み戻し結果を、成功していない編集より優先する", async () => {
  let stored = "before";
  const shown = [];
  const queue = createConfirmedSettingsQueue(
    "default",
    async () => stored,
    async () => {
      stored = "partial";
      throw Error("write");
    },
    (v) => shown.push(v),
  );
  await queue.reload();
  await assert.rejects(queue.update("requested"));
  assert.equal(queue.getCurrent(), "partial");
  assert.deepEqual(shown, ["before", "partial"]);
});
