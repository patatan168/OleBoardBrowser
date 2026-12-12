import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const pluginPath = require.resolve("./withAndroidLayoutTrace.js");

/** 環境変数を変えた状態で、モジュール初期化時の診断ビルド判定を読み直す。 */
function loadPlugin(enabled) {
  if (enabled) process.env.EXPO_PUBLIC_THREAD_LAYOUT_TRACE = "1";
  else delete process.env.EXPO_PUBLIC_THREAD_LAYOUT_TRACE;
  delete require.cache[pluginPath];
  return require(pluginPath);
}

test.after(() => {
  delete process.env.EXPO_PUBLIC_THREAD_LAYOUT_TRACE;
  delete require.cache[pluginPath];
});

test("通常ビルドではAndroid Manifestの変更処理を追加しない", () => {
  const withAndroidLayoutTrace = loadPlugin(false);
  const config = { name: "Test", slug: "test" };

  assert.equal(withAndroidLayoutTrace(config), config);
  assert.equal(config.mods, undefined);
});

test("明示した診断ビルドだけAndroid Manifestの変更処理を追加する", () => {
  const withAndroidLayoutTrace = loadPlugin(true);
  const config = withAndroidLayoutTrace({ name: "Test", slug: "test" });

  assert.equal(typeof config.mods?.android?.manifest, "function");
});
