/** ホーム一覧の初期配置、先読み予算、実測更新時の推定高の再利用を検証する。 */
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
  if (
    ts.isVariableDeclaration(node) &&
    ["estimatedHeights", "layout", "scrollContent", "preparingThreadStart", "fastScroll", "preparationHeight"].includes(
      node.name.getText(source),
    )
  )
    declarations.set(node.name.getText(source), node.initializer.getText(source));
  if (ts.isCallExpression(node) && node.expression.getText(source) === "usePrioritizedMountRanges") {
    const budget = node.arguments.find(ts.isObjectLiteralExpression);
    declarations.set("budget", budget.getText(source));
  }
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
    `(function(items, viewportWidth, measuredHeights, estimateItemHeight) { const itemKeys = items.map(item => item.key); const itemIndexByKey = new Map(itemKeys.map((key,index)=>[key,index])); const preparedHeights = null; const estimatedHeights = ${declarations.get("estimatedHeights")}; const layout = ${declarations.get("layout")}; return layout; })`,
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

test("取得中にスクロール領域を先に置き、取得完了後に0件の場合だけ空表示に戻す", () => {
  const { outputText } = ts.transpileModule(`(${declarations.get("scrollContent")})`, {
    fileName: "list.tsx",
    compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022 },
  });
  const render = (prepareScrollView, items) =>
    vm.runInNewContext(outputText, {
      React: { createElement: (type, props, ...children) => ({ type, props, children }) },
      View: "View",
      Reanimated: { ScrollView: "ScrollView" },
      Platform: { OS: "android" },
      LaidOutScrollPlaceholder: "Placeholder",
      mountedCellContainerRef: {},
      fastScroll: false,
      supportsNativeMountedCellCoverage: true,
      textPreview: undefined,
      renderModelId: 1,
      previewGeometry: undefined,
      coverageSource: {},
      resolvePlaceholderCoverage: null,
      nativeScrollOffset: {},
      nativeRebase: {},
      stopMomentumSequence: 0,
      styles: {},
      emptyComponent: "0件",
      prepareScrollView,
      items,
      scrollRef: {},
      nativeScrollHandler: null,
      onRefresh: undefined,
      SCROLL_EVENT_THROTTLE: 16,
      historySwipeEnabled: false,
      viewportHeight: 600,
      layout: { totalHeight: 0 },
      correctionDebt: 0,
      renderRanges: [],
    });
  assert.equal(render(true, []).children.at(-1).type, "ScrollView");
  assert.equal(render(false, [{}]).children.at(-1).type, "ScrollView");
  assert.equal(render(false, []).children.at(-1), "0件");
});

test("画面外の追加を3行に絞るのは先頭で静止中のスレッド一覧だけ", () => {
  const run = new vm.Script(
    `const preparationHeight = ${declarations.get("preparationHeight")}; const preparingThreadStart = ${declarations.get("preparingThreadStart")}; (${declarations.get("budget")})`,
  );
  const limit = (options) => {
    const budget = run.runInNewContext({
      viewportHeight: 600,
      stabilizeItemHeight: true,
      fastScroll: false,
      renderOffset: 0,
      scrollActiveRef: { current: false },
      scrollbarBusy: false,
      ...options,
    });
    return budget.cost / budget.getCost(0);
  };
  assert.equal(limit({}), 3);
  assert.equal(limit({ stabilizeItemHeight: false }), 16);
  assert.equal(limit({ renderOffset: 180 }), 16);
  assert.equal(limit({ scrollActiveRef: { current: true } }), 16);
  assert.equal(limit({ scrollbarBusy: true }), 16);
});

test("高速の本文操作だけ進行先を3画面に広げ、つまみ操作と低速時は1画面を保つ", () => {
  const run = new vm.Script(
    `const fastScroll = ${declarations.get("fastScroll")};
     const preparationHeight = ${declarations.get("preparationHeight")};
     const preparingThreadStart = false;
     (${declarations.get("budget")})`,
  );
  const budget = (velocity, options = {}) =>
    run.runInNewContext({
      normalScroll: true,
      scrollbarBusy: false,
      isFastBoardScroll: boardLayout.isFastBoardScroll,
      scrollMotionRef: { current: { velocity } },
      viewportHeight: 600,
      priorityAheadDistance: 1800,
      ...options,
    });
  assert.equal(budget(14).height, 1800);
  assert.equal(budget(-14).height, 1800);
  assert.equal(budget(14).cost, 16);
  assert.equal(budget(3).height, 600);
  assert.equal(budget(14, { scrollbarBusy: true }).height, 600);
  assert.equal(budget(14, { normalScroll: false }).height, 600);
});

test("逆引きで実測を反映しても推定値を変更せず、重複キーと高密度の実測も従来と一致する", () => {
  const { createBoardListKeyIndex, createBoardVirtualizedLayout } = boardLayout;
  for (const last of ["f", "a"]) {
    const { keys, indexByKey } = createBoardListKeyIndex(["a", "b", "c", "d", "e", last].map((key) => ({ key })));
    const estimates = Object.freeze([10, 20, 30, 40, 50, 60]);
    const measured = new Map();
    for (const [key, height] of [
      ["a", 45],
      ["missing", 65],
      ["b", 0],
      ["e", 75],
      ["d", 88],
    ]) {
      measured.set(key, height);
      const expected = createBoardVirtualizedLayout(keys, measured, (i) => estimates[i]);
      assert.deepEqual(createBoardVirtualizedLayout(keys, measured, { estimates, indexByKey }), expected);
    }
  }
});
