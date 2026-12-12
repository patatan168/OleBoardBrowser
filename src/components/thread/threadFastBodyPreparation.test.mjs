import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { getDirectionalVirtualizedPriorityRange } from "../../functions/thread/virtualizedRenderRange.ts";

const source = ts.createSourceFile(
  "list.tsx",
  readFileSync(new URL("./ThreadVirtualizedList.tsx", import.meta.url), "utf8"),
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TSX,
);
let initializer;
const visit = (node) => {
  if (ts.isVariableDeclaration(node) && node.name.getText(source) === "contentPreparationRange")
    initializer = node.initializer;
  ts.forEachChild(node, visit);
};
visit(source);
assert.ok(initializer);
const code = ts.transpileModule(`(${initializer.getText(source)})`, {
  compilerOptions: { target: ts.ScriptTarget.ES2022 },
}).outputText;

/** 本番の準備帯式を評価し、遠い長文の継続描画だけが止まる条件を調べる。 */
function range(overrides = {}) {
  return JSON.parse(
    JSON.stringify(
      vm.runInNewContext(code, {
        prioritizeJumpMount: false,
        requiredRenderRange: { start: 30, end: 39 },
        targetRenderRange: { start: 5, end: 80 },
        normalScrollPreparation: true,
        isFastBodyScroll: true,
        adaptiveRenderDistance: { direction: 1 },
        model: { length: 1000, indexAtOffset: (offset) => Math.floor(offset / 10) },
        transitionOffset: 300,
        viewportHeightRef: { current: 100 },
        getDirectionalVirtualizedPriorityRange,
        ...overrides,
      }),
    ),
  );
}

test("高速フリックは可視帯と進行先1画面の長文を準備し、セル保持範囲の全長文を進めない", () => {
  assert.deepEqual(range(), { start: 30, end: 50 });
  assert.deepEqual(range({ adaptiveRenderDistance: { direction: -1 } }), { start: 20, end: 40 });
  assert.deepEqual(range({ adaptiveRenderDistance: { direction: 0 } }), { start: 30, end: 40 });
  assert.deepEqual(range({ prioritizeJumpMount: true }), { start: 30, end: 39 });
});

test("停止後・通常速度・初回復元では既存の全文準備範囲を維持する", () => {
  assert.deepEqual(range({ isFastBodyScroll: false }), { start: 5, end: 80 });
  assert.deepEqual(range({ normalScrollPreparation: false }), { start: 5, end: 80 });
});
