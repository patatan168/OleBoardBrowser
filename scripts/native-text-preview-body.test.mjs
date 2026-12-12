/** 本文を変えずにアンカーのUTF-16範囲だけをnativeへ渡す契約を検証する。 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const source = await readFile(new URL("../src/components/thread/nativeTextPreview.ts", import.meta.url), "utf8");
const context = { exports: {} };
vm.runInNewContext(
  ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText,
  context,
);
const ranges = (...args) => JSON.parse(JSON.stringify(context.exports.getNativePreviewAnchorRanges(...args)));
const truncate = (...args) => context.exports.truncateNativeTextPreviewBody(...args);
test("絵文字・改行・複数アンカーのUTF-16範囲を保持する", () => {
  const tokens = [
    { type: "text", text: "😀本文\n" },
    { type: "anchor", text: ">>1-3", targets: [1, 2, 3] },
    { type: "text", text: " と " },
    { type: "anchor", text: ">>8", targets: [8] },
  ];
  const body = tokens.map((t) => t.text).join("");
  const result = ranges(body, tokens, true);
  assert.deepEqual(result, [
    [5, 10],
    [13, 16],
  ]);
  assert.deepEqual(
    result.map(([a, b]) => body.slice(a, b)),
    [">>1-3", ">>8"],
  );
});
test("旧APKはプレーン本文のみ許可し、装飾を落とさない", () => {
  assert.deepEqual(ranges("本文", [{ type: "text", text: "本文" }], false), []);
  assert.equal(ranges(">>1", [{ type: "anchor", text: ">>1", targets: [1] }], false), null);
});
test("URL・識別子・元本文との不一致を除外する", () => {
  assert.equal(ranges("url", [{ type: "url", link: { url: "url" } }], true), null);
  assert.equal(ranges("ID:a", [{ type: "identity", text: "ID:a", value: "a", identityKind: "id" }], true), null);
  assert.equal(ranges("本文", [{ type: "text", text: "別の本文" }], true), null);
});

test("native仮本文は600 UTF-16文字までに抑え、絵文字を途中で切らない", () => {
  assert.equal(truncate("a".repeat(700)).length, 600);
  assert.equal(truncate(`${"a".repeat(599)}😀末尾`), "a".repeat(599), "上位サロゲートだけを残さない");
  assert.equal(truncate("短文"), "短文");
});
