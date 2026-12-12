/** 起動時の読込と設定保存・復元を競合させ、実フックの採用値を確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";

const initial = { enabled: false, intervalMinutes: 60, boards: [] };
const saved = {
  enabled: true,
  intervalMinutes: 120,
  boards: [
    { boardUrl: "https://example.invalid/debt/", boardName: "TEST", titleRules: [{ pattern: "target", regex: false }] },
  ],
};
function fixture() {
  let resolve, reject;
  const pending = new Promise((a, b) => {
    resolve = a;
    reject = b;
  });
  const shown = [],
    errors = [],
    effects = [];
  const { useHomeBackgroundDatSettings: createSettings } = loadTypeScriptModule(
    new URL("./useHomeBackgroundDatSettings.ts", import.meta.url),
    {
      react: {
        useState: (v) => [v, (next) => shown.push(next)],
        useRef: (v) => ({ current: v }),
        useCallback: (f) => f,
        useEffect: (f) => effects.push(f),
      },
      "@/functions/backgroundDat/backgroundDatSettings": {
        DEFAULT_BACKGROUND_DAT_SETTINGS: initial,
        loadBackgroundDatSettings: () => pending,
      },
    },
  );
  const api = createSettings((...args) => errors.push(args));
  const cleanup = effects[0]();
  return {
    api,
    shown,
    errors,
    resolve,
    reject,
    cleanup,
    effect: effects[0],
    flush: () => new Promise((r) => setImmediate(r)),
  };
}
test("保存値が読めたときだけ起動時の設定を採用する", async () => {
  const f = fixture();
  assert.equal(f.api.backgroundDatSettings, initial);
  assert.equal(f.shown.length, 0);
  f.resolve(saved);
  await f.flush();
  assert.equal(f.shown.at(-1), saved);
  assert.equal(f.errors.length, 0);
});
for (const name of ["設定画面で保存", "バックアップから復元"]) {
  test(`${name}した値を、後から完了した起動時の読込で上書きしない`, async () => {
    const f = fixture();
    f.api.applyBackgroundDatSettings(saved);
    f.resolve(initial);
    await f.flush();
    assert.deepEqual(f.shown, [saved]);
    assert.equal(f.errors.length, 0);
  });
}
test("保存・復元後に到着した古い読込エラーを表示しない", async () => {
  const f = fixture();
  f.api.applyBackgroundDatSettings(saved);
  f.reject(Error("old read"));
  await f.flush();
  assert.deepEqual(f.shown, [saved]);
  assert.equal(f.errors.length, 0);
});
test("起動時の読込失敗は通知し、保存済みデータを書き換えない", async () => {
  const f = fixture();
  f.reject(Error("private storage details"));
  await f.flush();
  assert.equal(f.shown.length, 0);
  assert.equal(f.errors.length, 1);
  assert.match(f.errors[0][0], /読み込めません/);
  assert.ok(!f.errors.flat().some((v) => v.includes("private")));
});
for (const outcome of ["resolve", "reject"]) {
  test(`アンマウント後の${outcome}を反映しない`, async () => {
    const f = fixture();
    f.cleanup();
    f[outcome](outcome === "resolve" ? saved : Error("read"));
    await f.flush();
    assert.equal(f.shown.length, 0);
    assert.equal(f.errors.length, 0);
  });
}
test("effectの再セットアップでは前回の読込を無効化する", async () => {
  const f = fixture();
  f.cleanup();
  const cleanup = f.effect();
  f.resolve(saved);
  await f.flush();
  assert.deepEqual(f.shown, [saved]);
  cleanup();
});
