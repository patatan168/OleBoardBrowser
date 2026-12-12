/** 実リストのmemoを実行し、実測高の更新では全タイトルを再走査しないことを確認する。 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import * as boardLayout from "../src/functions/board/boardVirtualizedList.ts";

const source = ts.createSourceFile(
  "list.tsx",
  readFileSync(new URL("../src/components/home/BoardVirtualizedList.tsx", import.meta.url), "utf8"),
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TSX,
);
const declarations = new Map();
function visit(node) {
  if (ts.isVariableDeclaration(node) && ["estimatedHeights", "layout"].includes(node.name.getText(source)))
    declarations.set(node.name.getText(source), node.initializer.getText(source));
  ts.forEachChild(node, visit);
}
visit(source);

test("実測更新100回で4000タイトルの推定を繰り返さず、幅とデータの変更では更新する", () => {
  const slots = [];
  let cursor = 0,
    estimates = 0;
  const memoize = (run, deps) => {
    const slot = cursor++;
    if (!slots[slot]?.deps.every((value, i) => Object.is(value, deps[i]))) slots[slot] = { deps, value: run() };
    return slots[slot].value;
  };
  const { createBoardVirtualizedLayout } = boardLayout;
  const context = { useMemo: memoize, createBoardVirtualizedLayout };
  const code = ts.transpileModule(
    `(function(items, viewportWidth, measuredHeights, estimateItemHeight) { const itemKeys = items.map(item => item.key); const preparedHeights = null; const estimatedHeights = ${declarations.get("estimatedHeights")}; const layout = ${declarations.get("layout")}; return layout; })`,
    { compilerOptions: { target: ts.ScriptTarget.ES2022 } },
  ).outputText;
  const render = vm.runInNewContext(code, context);
  const estimate = (item, width) => {
    estimates++;
    return (item.title.length * 20) / width + 52;
  };
  const items = Array.from({ length: 4000 }, (_, i) => ({ key: String(i), title: `title ${i}` }));
  let measured = new Map();
  const run = (nextItems, width) => {
    cursor = 0;
    return render(nextItems, width, measured, estimate);
  };
  run(items, 400);
  assert.equal(estimates, 4000);
  for (let i = 0; i < 100; i++) {
    measured = new Map(measured).set(String(i), 80);
    assert.equal(run(items, 400).heights[i], 80);
  }
  assert.equal(estimates, 4000);
  run(items, 800);
  assert.equal(estimates, 8000);
  const updated = [...items];
  updated[3000] = { ...items[3000], title: "changed long title" };
  assert.notEqual(run(updated, 800).heights[3000], run(items, 800).heights[3000]);
  assert.equal(estimates, 16000);
});
