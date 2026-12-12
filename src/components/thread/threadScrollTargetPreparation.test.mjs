import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

test("バーの小数indexはAA準備後の中心座標を使い、旧見積もりの中心へ移動しない", () => {
  const ast = ts.createSourceFile(
    "controller.ts",
    readFileSync(new URL("./useThreadScrollController.ts", import.meta.url), "utf8"),
    ts.ScriptTarget.Latest,
    true,
  );
  let initializer;
  const visit = (node) => {
    if (ts.isVariableDeclaration(node) && node.name.getText(ast) === "handleScrollbarScroll")
      initializer = node.initializer;
    ts.forEachChild(node, visit);
  };
  visit(ast);
  assert.ok(initializer);
  const calls = [];
  let prepared = false;
  const pending = { current: null };
  const noop = () => {};
  const context = vm.createContext({
    useCallback: (fn) => fn,
    cancelPostedResponseEndIntent: noop,
    pendingLatestJumpRef: { current: false },
    restoreCompletedRef: { current: true },
    initialEndRestoreRuntimeRef: { current: null },
    interruptInitialEndRestoreAtCurrentPosition: noop,
    searchVisible: false,
    searchRestorePendingRef: { current: false },
    discardSearchReturnPosition: noop,
    cancelSearchAnchorRequest: noop,
    displayedDatRef: { current: Array(4000) },
    activeScrollbarTargetRef: { current: null },
    pendingScrollbarTargetRef: pending,
    scrollbarSettleTokenRef: { current: 0 },
    listViewportHeightRef: { current: 712 },
    listContentHeightRef: { current: 10000 },
    listRef: {
      current: {
        prepareScrollTarget: (position) => {
          calls.push(`prepare:${position}`);
          prepared = true;
        },
        getLayout: (index) => {
          calls.push(`read:${index}`);
          return index === 10
            ? { y: 1000, height: prepared ? 100 : 500 }
            : { y: prepared ? 1100 : 1500, height: prepared ? 600 : 800 };
        },
      },
    },
    drainScrollbarScrollQueue: () => calls.push("dispatch"),
  });
  const code = ts.transpileModule(`(${initializer.getText(ast)})`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const scroll = vm.runInContext(code, context);
  scroll(10.5);
  assert.deepEqual(calls, ["prepare:10.5", "read:10", "read:11", "dispatch"]);
  assert.equal(pending.current.offset, 869);
  assert.equal(pending.current.viewPosition, 0.5);
  assert.equal(pending.current.index, 11);
});
