import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";

const keys = Array.from({ length: 768 }, (_, index) => `context:hash:${index}:normal`);
const seed = { first: 0xdeadbeef, second: 0x41c6ce57 };

/** native呼び出し境界だけを差し替えてAndroid用モジュールを実行する。 */
function fixture(native) {
  return loadTypeScriptModule(
    new URL("./threadLayoutKeyHashNative.android.ts", import.meta.url),
    {
      "expo-modules-core": { requireOptionalNativeModule: () => native },
      "./threadLayoutTrace": { traceThreadLayout: () => {} },
    },
    { performance },
  ).appendThreadLayoutKeysHashNative;
}

test("大量キーだけをnativeへ渡し、符号付き32bit状態を復元する", () => {
  let args;
  const append = fixture({
    appendThreadLayoutKeysHash: (...values) => {
      args = values;
      return [-10, 27];
    },
  });
  assert.deepEqual({ ...append(keys, 0, seed) }, { first: -10, second: 27 });
  assert.equal(args[0], keys);
  assert.deepEqual(args.slice(1), [0, seed.first | 0, seed.second | 0]);
  assert.equal(seed.first, 0xdeadbeef);
});

test("末尾追加では既存部分をブリッジへ再転送しない", () => {
  let args;
  const append = fixture({
    appendThreadLayoutKeysHash: (...values) => {
      args = values;
      return [1, 2];
    },
  });
  append(keys, 256, seed);
  assert.deepEqual(Array.from(args[0]), keys.slice(256));
  assert.equal(args[1], 0);
});

test("小さい差分と不正な範囲はnativeを呼ばない", () => {
  let calls = 0;
  const append = fixture({
    appendThreadLayoutKeysHash: () => {
      calls++;
      return [1, 2];
    },
  });
  for (const start of [257, -1, 769, Number.NaN]) assert.equal(append(keys, start, seed), null);
  assert.equal(calls, 0);
});

test("旧native・不正な返却値・例外時はJavaScriptへ戻す", () => {
  for (const native of [
    null,
    {},
    ...[null, [], [1], [1, 2, 3], [1.5, 2], [2 ** 32, 0], [Number.NaN, 0], ["1", 0]].map((result) => ({
      appendThreadLayoutKeysHash: () => result,
    })),
    {
      appendThreadLayoutKeysHash: () => {
        throw new Error("old native");
      },
    },
  ]) {
    assert.equal(fixture(native)(keys, 0, seed), null);
  }
});

test("非ASCIIキーはブリッジの文字変換へ依存せず既存のUTF-16走査を使う", () => {
  let calls = 0;
  const append = fixture({
    appendThreadLayoutKeysHash: () => {
      calls++;
      return [1, 2];
    },
  });
  for (const key of ["日本語", "😀", "\ud800"]) assert.equal(append([...keys, key], 0, seed), null);
  assert.equal(calls, 0);
});

test("Android以外の実装はJavaScriptによる照合を維持する", () => {
  const append = loadTypeScriptModule(
    new URL("./threadLayoutKeyHashNative.ts", import.meta.url),
    {},
  ).appendThreadLayoutKeysHashNative;
  assert.equal(append(keys, 0, seed), null);
});
