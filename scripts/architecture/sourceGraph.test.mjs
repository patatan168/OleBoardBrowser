/** 実行時・型だけの依存、platform別解決、遅延importの違いを最小のモジュール群で検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { analyzeSourceArchitecture } from "./sourceGraph.mjs";

const run = (files) => analyzeSourceArchitecture(new Map(Object.entries(files)));

test("共有依存と型だけの相互参照を、実行時の循環にしない", () => {
  const results = run({
    "src/functions/a.ts": 'import type { B } from "./b"; export const a=1;',
    "src/functions/b.ts": 'import type { a } from "./a";export type B=typeof a;',
  });
  assert.ok(results.every((result) => result.cycles.length === 0 && result.layerViolations.length === 0));
});
test("nativeの実装でだけ発生する循環を、Webと分けて検出する", () => {
  const results = run({
    "src/a.ts": 'export { b } from "./b";',
    "src/b.ts": "export const b=1;",
    "src/b.native.ts": 'export { b } from "./a";',
  });
  assert.equal(results.find((r) => r.platform === "android").cycles.length, 1);
  assert.equal(results.find((r) => r.platform === "ios").cycles.length, 1);
  assert.equal(results.find((r) => r.platform === "web").cycles.length, 0);
});
test("画面部品への逆依存は型だけでも検出し、画面からデータへの参照は許可する", () => {
  const results = run({
    "src/functions/data.ts": 'import type { Component } from "@/components/Panel";export type Data=Component;',
    "src/components/Panel.tsx": 'import type { Data } from "@/functions/data";export type Component=Data;',
  });
  for (const result of results)
    assert.deepEqual(result.layerViolations, [{ from: "src/functions/data.ts", to: "src/components/Panel.tsx" }]);
});
test("遅延importも追跡し、android固有実装をnativeより優先する", () => {
  const results = run({
    "src/a.ts": 'export const load=()=>import("./b");',
    "src/b.android.ts": "export const b=1;",
    "src/b.native.ts": 'export {load} from "./a";',
    "src/b.ts": "export const b=1;",
  });
  assert.equal(results.find((r) => r.platform === "android").cycles.length, 0);
  assert.equal(results.find((r) => r.platform === "ios").cycles.length, 1);
  assert.equal(results.find((r) => r.platform === "web").cycles.length, 0);
});

test("platform指定より外側でTS・TSXの拡張子優先順を適用する", () => {
  const results = run({
    "src/a.ts": 'export { b } from "./b";',
    "src/b.ts": "export const b=1;",
    "src/b.android.tsx": 'export { b } from "./a";',
  });
  assert.ok(results.every((result) => result.cycles.length === 0));
});
