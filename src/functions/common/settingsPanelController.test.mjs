/** 設定画面の再読込、権限確認、保存失敗と画面寿命の競合を実行して確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { createSettingsPanelController } from "./settingsPanelController.ts";

const deferred = () => {
  let resolve;
  const promise = new Promise((r) => {
    resolve = r;
  });
  return { promise, resolve };
};
function fixture() {
  const data = { stored: "original", failRead: false, failSave: false, writes: [], states: [] };
  const controller = createSettingsPanelController(
    "設定",
    async () => {
      if (data.failRead) throw Error("read");
      return data.stored;
    },
    async (value) => {
      data.writes.push(value);
      data.stored = value;
      if (data.failSave) throw Error("registration");
      return value;
    },
    (state) => data.states.push(state),
  );
  return { data, controller, state: () => data.states.at(-1) };
}
test("読込失敗を表示し、保存せず、再試行で保存済み値を表示する", async () => {
  const { data, controller, state } = fixture();
  data.failRead = true;
  await controller.open();
  assert.equal(state().value, null);
  assert.match(state().message, /read/);
  assert.equal(await controller.update("bad"), false);
  assert.deepEqual(data.writes, []);
  data.failRead = false;
  await controller.open();
  assert.equal(state().value, "original");
});
test("連打しても権限確認と保存は一度だけ実行する", async () => {
  const { data, controller, state } = fixture();
  await controller.open();
  const pending = deferred();
  let calls = 0;
  const first = controller.update("new", async () => {
    calls++;
    await pending.promise;
  });
  assert.equal(await controller.update("other"), false);
  assert.equal(state().busy, true);
  assert.equal(state().value, "original");
  pending.resolve();
  assert.equal(await first, true);
  assert.equal(calls, 1);
  assert.deepEqual(data.writes, ["new"]);
  assert.equal(state().value, "new");
});
test("権限拒否は表示し、保存しない", async () => {
  const { data, controller, state } = fixture();
  await controller.open();
  assert.equal(
    await controller.update("new", async () => {
      throw Error("通知が許可されていません");
    }),
    false,
  );
  assert.match(state().message, /通知が許可/);
  assert.deepEqual(data.writes, []);
});
test("権限確認中に閉じた画面からは、後で許可されても保存しない", async () => {
  const { data, controller } = fixture();
  await controller.open();
  const pending = deferred();
  const first = controller.update("new", () => pending.promise);
  controller.close();
  pending.resolve();
  assert.equal(await first, false);
  assert.deepEqual(data.writes, []);
});
test("保存後の登録失敗では、古い値へ巻き戻さず保存実値とエラーを表示する", async () => {
  const { data, controller, state } = fixture();
  await controller.open();
  data.failSave = true;
  assert.equal(await controller.update("new"), false);
  assert.equal(state().value, "new");
  assert.match(state().message, /registration/);
});
test("保存後の読込も失敗したら編集を止め、復旧後に再操作する", async () => {
  const { data, controller, state } = fixture();
  await controller.open();
  data.failSave = true;
  data.failRead = true;
  await controller.update("new");
  assert.equal(state().value, null);
  await controller.update("bad");
  assert.deepEqual(data.writes, ["new"]);
  data.failRead = false;
  data.failSave = false;
  await controller.open();
  assert.equal(state().value, "new");
  assert.equal(await controller.update("recovered"), true);
});
test("古い読込が新しい画面の値を公開しない", async () => {
  const pending = deferred();
  const states = [];
  let count = 0;
  const controller = createSettingsPanelController(
    "設定",
    () => (++count === 1 ? pending.promise : Promise.resolve("fresh")),
    async (v) => v,
    (s) => states.push(s),
  );
  const old = controller.open();
  await Promise.resolve();
  controller.close();
  const fresh = controller.open();
  pending.resolve("old");
  await Promise.all([old, fresh]);
  assert.equal(states.at(-1).value, "fresh");
  assert.ok(!states.some((s) => s.value === "old"));
});

test("保存先へ画面読込時の値を渡し、競合時は読み直す", async () => {
  let stored = ["before"];
  const shown = [];
  const controller = createSettingsPanelController(
    "設定",
    async () => stored,
    async (_value, previous) => {
      assert.deepEqual(previous, ["before"]);
      throw Error("他の保存で変更されました");
    },
    (value) => shown.push(value),
  );
  await controller.open();
  stored = ["external"];
  assert.equal(await controller.update(["edit"]), false);
  assert.deepEqual(shown.at(-1).value, ["external"]);
});
