/** 設定画面の連続保存・読込失敗・一括削除の重複と、古い非同期結果を検証する。 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { componentFixture } from "../../../scripts/helpers/componentFixture.mjs";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

const policy = JSON.parse(readFileSync(new URL("../../constants/mediaCachePolicy.json", import.meta.url), "utf8"));
const defaults = Object.fromEntries(Object.entries(policy.caches).map(([key, spec]) => [key, spec.defaultMb]));
const tick = () => new Promise((resolve) => setImmediate(resolve));

/** フックを実行するテスト用ホスト。再描画しても同じコンポーネントを使う。 */
function HookHost({ useSettings }) {
  return useSettings();
}
function deferred() {
  let resolve, reject;
  const promise = new Promise((a, b) => {
    resolve = a;
    reject = b;
  });
  return { promise, resolve, reject };
}

function fixture({ load = async () => defaults, save = async () => {}, clear = async () => {}, managed = true } = {}) {
  const h = componentFixture();
  const { useMediaCacheSettings } = loadProjectModule(
    new URL("./useMediaCacheSettings.ts", import.meta.url),
    {
      react: h.react,
      "@/constants/mediaCachePolicy.json": policy,
      "@/functions/media/mediaCacheSettings": { loadMediaCacheLimits: load, saveMediaCacheLimits: save },
      "@/functions/media/mediaPreviewCache": {
        getMediaPreviewCacheInfo: async () => (managed ? { managed: true, limits: defaults } : { managed: false }),
        clearMediaPreviewCache: clear,
      },
    },
    { Error },
  );
  return {
    current: () => h.render(HookHost, { useSettings: useMediaCacheSettings }),
    unmount: () => h.render(() => null),
  };
}

test("読込失敗時に初期値を書き込まず、設定画面を未読込のまま保つ", async () => {
  const writes = [];
  const h = fixture({
    load: async () => {
      throw new Error("read failed");
    },
    save: async (v) => writes.push(v),
  });
  h.current();
  await tick();
  assert.equal(h.current().loaded, false);
  await h.current().update("imageMb", 500);
  assert.equal(writes.length, 0);
});

test("古い保存の失敗で、新しい保存成功の値とエラー表示を巻き戻さない", async () => {
  const first = deferred();
  let calls = 0;
  const h = fixture({ save: () => (++calls === 1 ? first.promise : Promise.resolve()) });
  h.current();
  await tick();
  const old = h.current().update("imageMb", 400);
  const latest = h.current().update("imageMb", 500);
  first.reject(new Error("old failure"));
  await Promise.all([old, latest]);
  assert.equal(h.current().limits.imageMb, 500);
  assert.equal(h.current().error, null);
});

test("一括削除は連打しても一度だけ実行し、失敗を成功表示にしない", async () => {
  const operation = deferred();
  let calls = 0;
  const h = fixture({
    clear: () => {
      calls++;
      return operation.promise;
    },
  });
  h.current();
  await tick();
  const a = h.current().clear(),
    b = h.current().clear();
  assert.equal(calls, 1);
  operation.reject(new Error("画像を削除できません"));
  await Promise.all([a, b]);
  assert.equal(h.current().message, null);
  assert.match(h.current().error, /画像を削除できません/);
});

test("未対応環境では容量設定を読み書きせず、画面を表示できる", async () => {
  let reads = 0;
  const h = fixture({
    managed: false,
    load: async () => {
      reads++;
      return defaults;
    },
  });
  h.current();
  await tick();
  assert.equal(h.current().loaded, true);
  assert.equal(reads, 0);
});

test("画面を閉じた後に保存が失敗しても、破棄済みの画面状態を更新しない", async () => {
  const operation = deferred();
  const h = fixture({ save: () => operation.promise });
  h.current();
  await tick();
  const save = h.current().update("imageMb", 500);
  h.unmount();
  operation.reject(new Error("late"));
  await save;
});
