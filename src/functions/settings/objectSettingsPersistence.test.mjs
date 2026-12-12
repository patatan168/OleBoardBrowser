/** 設定画面の編集とバックアップ復元が同じ保存領域を使う場合の競合を検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

const cases = [
  ["../backgroundDat/backgroundDatSettings.ts", "BackgroundDat", { enabled: true, intervalMinutes: 120 }],
  ["../notification/notificationSettings.ts", "Notification", { notifyOwnReplies: true }],
  ["../post/kakikomiSettings.ts", "Kakikomi", { saveHistory: true }],
];

/** 旧形式を読み込ませ、次の保存が確定するタイミングを操作する。 */
function fixture(path, name, value) {
  let stored = value;
  let pauseWrite;
  const api = loadProjectModule(new URL(path, import.meta.url), {
    "@react-native-async-storage/async-storage": {
      getItem: async () => stored,
      setItem: async (_key, next) => {
        const wait = pauseWrite;
        pauseWrite = undefined;
        await wait;
        stored = next;
      },
    },
  });
  return {
    load: api[`load${name}Settings`],
    save: api[`save${name}Settings`],
    raw: () => stored,
    holdNextWrite: (promise) => {
      pauseWrite = promise;
    },
  };
}

for (const [path, name, restored] of cases) {
  test(`${name}は先行する復元を待って古い編集を拒否し、読み直し後の編集は保存する`, async () => {
    const f = fixture(path, name, "{}");
    const previous = await f.load();
    const gate = Promise.withResolvers();
    f.holdNextWrite(gate.promise);
    const restore = f.save({ ...previous, ...restored });
    const staleSave = assert.rejects(f.save(previous, previous), /設定が変更されています/u);
    const readback = f.load();
    gate.resolve();
    await Promise.all([restore, staleSave]);
    const actual = await readback;
    assert.deepEqual(JSON.parse(f.raw()), JSON.parse(JSON.stringify({ ...previous, ...restored })));
    assert.equal(JSON.stringify(actual), f.raw());
    await f.save(previous, actual);
    assert.equal(f.raw(), JSON.stringify(previous));
  });

  test(`${name}は空の保存値を破損として扱い、明示的な復元で修復する`, async () => {
    const f = fixture(path, name, "");
    await assert.rejects(f.load(), /保存データを読み込めません/u);
    await assert.rejects(f.save(restored, restored), /保存データを読み込めません/u);
    assert.equal(f.raw(), "");
    await f.save(restored);
    assert.equal(JSON.stringify(await f.load()), f.raw());
  });
}
