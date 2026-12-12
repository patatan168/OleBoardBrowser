import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

/** Reactの状態を再描画間で維持し、保存境界と起動時の非同期競合を検証する。 */
function fixture(initial = null, pendingRead = null) {
  const slots = [];
  let cursor = 0;
  let effect;
  let cleanup;
  let stored = initial;
  let failRead = false;
  let failWrite = false;
  let writes = 0;
  const hook = loadProjectModule(new URL("./useTutorial.ts", import.meta.url), {
    react: {
      useState(initialValue) {
        const index = cursor++;
        if (!(index in slots)) slots[index] = initialValue;
        return [
          slots[index],
          (value) => {
            slots[index] = value;
          },
        ];
      },
      useRef(value) {
        const index = cursor++;
        if (!(index in slots)) slots[index] = { current: value };
        return slots[index];
      },
      useCallback: (fn) => fn,
      useEffect: (fn) => {
        effect = fn;
      },
    },
    "@react-native-async-storage/async-storage": {
      getItem: async () => {
        if (failRead) throw Error("read");
        return pendingRead ?? stored;
      },
      setItem: async (_key, value) => {
        writes++;
        if (failWrite) throw Error("write");
        stored = value;
      },
    },
  }).useTutorial;
  const render = () => {
    cursor = 0;
    return hook();
  };
  render();
  return {
    render,
    mount: async () => {
      cleanup = effect();
      await new Promise(setImmediate);
    },
    unmount: () => cleanup(),
    failRead: () => {
      failRead = true;
    },
    failWrite: (value) => {
      failWrite = value;
    },
    stored: () => stored,
    writes: () => writes,
  };
}

for (const value of [null, "", "invalid", "done"]) {
  test(`初回判定: ${JSON.stringify(value)}`, async () => {
    const f = fixture(value);
    assert.equal(f.render().ready, false);
    await f.mount();
    assert.equal(f.render().ready, true);
    assert.equal(f.render().visible, value !== "done");
    assert.equal(f.writes(), 0);
  });
}

test("終了状態を保存して再起動時は自動表示せず、手動では先頭から何度でも開ける", async () => {
  const f = fixture();
  await f.mount();
  await f.render().dismiss();
  assert.equal(f.render().visible, false);
  assert.equal(f.stored(), "done");
  const restarted = fixture(f.stored());
  await restarted.mount();
  assert.equal(restarted.render().visible, false);
  restarted.render().open();
  assert.equal(restarted.render().visible, true);
  await restarted.render().dismiss();
  restarted.render().open();
});

test("保存失敗は表示を維持してエラーを伝え、再操作で終了できる", async () => {
  const f = fixture();
  await f.mount();
  f.failWrite(true);
  await f.render().dismiss();
  assert.equal(f.render().visible, true);
  assert.match(f.render().error, /保存できません/);
  assert.equal(f.render().saving, false);
  assert.equal(f.stored(), null);
  f.failWrite(false);
  await f.render().dismiss();
  assert.equal(f.render().visible, false);
  assert.equal(f.render().error, null);
});

test("終了の連打を一度の保存にまとめる", async () => {
  const f = fixture();
  await f.mount();
  await Promise.all([f.render().dismiss(), f.render().dismiss()]);
  assert.equal(f.writes(), 1);
});

test("初回判定の読込失敗でも案内を開ける", async () => {
  const f = fixture();
  f.failRead();
  await f.mount();
  assert.equal(f.render().visible, true);
  await f.render().dismiss();
  assert.equal(f.render().visible, false);
});

test("遅い初回判定が手動表示や終了を上書きしない", async () => {
  let resolve;
  const f = fixture(
    null,
    new Promise((done) => {
      resolve = done;
    }),
  );
  await f.mount();
  f.render().open();
  resolve("done");
  await new Promise(setImmediate);
  assert.equal(f.render().visible, true);
  await f.render().dismiss();
  assert.equal(f.render().visible, false);
});

test("終了後に遅い未完了判定が返っても再表示しない", async () => {
  let resolve;
  const f = fixture(
    null,
    new Promise((done) => {
      resolve = done;
    }),
  );
  await f.mount();
  f.render().open();
  await f.render().dismiss();
  resolve(null);
  await new Promise(setImmediate);
  assert.equal(f.render().visible, false);
});

test("アンマウント後に初回判定が返っても表示状態を変えない", async () => {
  let resolve;
  const f = fixture(
    null,
    new Promise((done) => {
      resolve = done;
    }),
  );
  await f.mount();
  f.unmount();
  resolve(null);
  await new Promise(setImmediate);
  assert.equal(f.render().visible, false);
});
