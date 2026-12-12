/** native計測の入力・結果と、非対応APKでの既存推定への復帰を検証する。 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

function load(native, platform = "android") {
  const source = readFileSync(new URL("../src/functions/board/prepareNativeThreadHeights.ts", import.meta.url), "utf8");
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } })
      .outputText,
    {
      exports,
      require: (name) =>
        name === "expo"
          ? { requireOptionalNativeModule: () => native }
          : { Platform: { OS: platform }, StyleSheet: { hairlineWidth: 0.381 } },
    },
  );
  return exports.prepareNativeThreadHeights;
}

test("実タイトルと行幅だけを渡し、4000行の実計測結果をキーへ対応させる", async () => {
  const items = Array.from({ length: 4000 }, (_, i) => ({ key: String(i), title: `異なるタイトル${i}` }));
  let calls = 0;
  const run = load({
    supportsHomeRowMeasurements: true,
    measureHomeRows: async (titles, width) => {
      calls++;
      assert.equal(titles.length, 4000);
      assert.equal(titles[3999], items[3999].title);
      assert.equal(width, 371);
      return titles.map((_, i) => 60 + (i % 4) * 20);
    },
  });
  const heights = await run(items, 371);
  assert.equal(calls, 1);
  assert.equal(heights.size, 4000);
  assert.equal(heights.get("3999"), 120);
});

test("旧APK・Android以外・無効幅・空一覧ではnativeへ不要な呼び出しを送らない", async () => {
  for (const [supported, platform, width, items] of [
    [false, "android", 371, [{ key: "a", title: "a" }]],
    [true, "ios", 371, [{ key: "a", title: "a" }]],
    [true, "android", NaN, [{ key: "a", title: "a" }]],
    [true, "android", 371, []],
  ]) {
    const run = load(
      {
        supportsHomeRowMeasurements: supported,
        measureHomeRows: () => {
          throw new Error("must not run");
        },
      },
      platform,
    );
    assert.equal(await run(items, width), null);
  }
});

test("欠けた結果・無効な高さを使わず、nativeの失敗は呼び出し元へ伝える", async () => {
  for (const heights of [[], [NaN], [0], [-1]]) {
    const run = load({ supportsHomeRowMeasurements: true, measureHomeRows: async () => heights });
    assert.equal(await run([{ key: "a", title: "a" }], 371), null);
  }
  const run = load({
    supportsHomeRowMeasurements: true,
    measureHomeRows: async () => {
      throw new Error("measurement failed");
    },
  });
  await assert.rejects(run([{ key: "a", title: "a" }], 371), /measurement failed/);
});
