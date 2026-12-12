/** OS登録の競合・変更・失敗復旧を、実際の登録関数へ遅延を注入して確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import * as serialQueue from "../common/serialTaskQueue.ts";

const settings = (enabled = true, intervalMinutes = 60) => ({ enabled, intervalMinutes, boards: [{}] });
function fixture() {
  const state = {
    registered: false,
    interval: 0,
    events: [],
    hold: null,
    available: true,
    stored: settings(),
    failRead: false,
  };
  const api = loadTypeScriptModule(new URL("./backgroundDatTask.ts", import.meta.url), {
    "react-native": { Platform: { OS: "android" } },
    "../common/serialTaskQueue.ts": serialQueue,
    "./backgroundDatSettings": {
      loadBackgroundDatSettings: async () => {
        if (state.failRead) throw Error("read");
        return state.stored;
      },
    },
    "./backgroundDatSync": {},
    "expo-task-manager": {
      isTaskDefined: () => true,
      isTaskRegisteredAsync: async () => state.registered,
      getTaskOptionsAsync: async () => ({ minimumInterval: state.interval }),
    },
    "expo-background-task": {
      BackgroundTaskStatus: { Available: 1 },
      getStatusAsync: async () => (state.available ? 1 : 0),
      registerTaskAsync: async (_name, options) => {
        state.events.push("register");
        await state.hold;
        state.registered = true;
        state.interval = options.minimumInterval;
      },
      unregisterTaskAsync: async () => {
        state.events.push("unregister");
        state.registered = false;
      },
    },
  });
  return { state, sync: api.syncBackgroundDatTaskRegistration };
}
test("登録待ちに設定が変わっても、後続のOS操作はその開始時の保存値で解除する", async () => {
  const { state, sync } = fixture();
  const gate = Promise.withResolvers();
  state.hold = gate.promise;
  const first = sync();
  await new Promise((resolve) => setImmediate(resolve));
  const second = sync();
  state.stored = settings(false);
  gate.resolve();
  await Promise.all([first, second]);
  assert.equal(state.registered, false);
  assert.deepEqual(state.events, ["register", "unregister"]);
});
test("同じ間隔は維持し、変更時のみ解除して再登録する", async () => {
  const { state, sync } = fixture();
  await sync();
  await sync();
  assert.deepEqual(state.events, ["register"]);
  state.stored = settings(true, 120);
  await sync();
  assert.deepEqual(state.events, ["register", "unregister", "register"]);
  assert.equal(state.interval, 120);
});
test("登録失敗が後続の再試行を止めない", async () => {
  const { state, sync } = fixture();
  state.available = false;
  await assert.rejects(sync(), /制限/);
  state.available = true;
  await sync();
  assert.equal(state.registered, true);
});
test("保存値を読めなければ既存登録を解除しない", async () => {
  const { state, sync } = fixture();
  await sync();
  state.failRead = true;
  await assert.rejects(sync(), /read/);
  assert.equal(state.registered, true);
  assert.deepEqual(state.events, ["register"]);
});
test("板条件がなければ登録を解除する", async () => {
  const { state, sync } = fixture();
  await sync();
  state.stored = { ...settings(), boards: [] };
  await sync();
  assert.equal(state.registered, false);
});
