import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import {
  areRangesEqual,
  calculateVirtualizedRenderRange,
  getAdaptiveVirtualizedDrawDistance,
  getThreadVirtualizedWindowMinimumReserve,
  resolveVirtualizedWindowRange,
  trimVirtualizedRenderRange,
} from "../../functions/thread/virtualizedRenderRange.ts";

test("配置窓のcommit後も移動callbackの参照を保ち、判定には最新commitの窓を使う", () => {
  const source = ts.createSourceFile(
    "list.tsx",
    readFileSync(new URL("./ThreadVirtualizedList.tsx", import.meta.url), "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  let initializer;
  const visit = (node) => {
    if (ts.isVariableDeclaration(node) && node.name.getText(source) === "updateVisibleRange")
      initializer = node.initializer;
    ts.forEachChild(node, visit);
  };
  visit(source);
  assert.ok(initializer);
  const { outputText } = ts.transpileModule(`(${initializer.getText(source)})`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  });
  let memo;
  let deps;
  let rangeUpdates = 0;
  let itemKeyReads = 0;
  let logicalOffset = 1100;
  let preparationRevision = 0;
  let viewport = { start: 10, end: 17 };
  let mediaPriorityRange = { start: 0, end: -1 };
  let mediaActiveRange = { start: 0, end: -1 };
  const windows = [];
  const noop = () => {};
  const visibleRangeRef = { current: { start: 0, end: 4 } };
  const context = vm.createContext({
    useCallback: (callback, nextDeps) => {
      if (!deps?.every((value, index) => value === nextDeps[index])) {
        memo = callback;
        deps = nextDeps;
      }
      return memo;
    },
    visibleRange: visibleRangeRef.current,
    visibleRangeRef,
    data: [],
    getItemMountCost: undefined,
    mayRenderItemBodyInChunks: undefined,
    drawDistance: 100,
    emitViewableItems: noop,
    anchorRequestRef: { current: null },
    endpointJumpRenderRef: { current: null },
    continuousProgrammaticScrollRef: { current: false },
    getLogicalOffset: () => logicalOffset,
    getMediaRange: (range) => trimVirtualizedRenderRange(range, (index) => [8, 11, 15, 18, 23].includes(index)),
    mayRenderItemMedia: () => true,
    retainedItemsResetPendingRef: { current: false },
    preparationRequestRef: { current: { range: { start: 0, end: -1 }, direction: 0, modelId: -1 } },
    longBodyPreparationRef: { current: { modelId: -1, index: -1, step: -1 } },
    reverseBodyPreparationRef: { current: { modelId: -1, index: -1 } },
    modelRef: {
      current: {
        length: 4000,
        indexAtOffset: (offset) => Math.floor(offset / 100),
        offsetForIndex: (index) => index * 100,
        getItemKey: () => {
          itemKeyReads += 1;
          return undefined;
        },
        heights: Array(4000).fill(100),
      },
    },
    viewportHeightRef: { current: 712 },
    scrollMotionRef: { current: { velocity: 0 } },
    getAdaptiveVirtualizedDrawDistance,
    getThreadVirtualizedWindowMinimumReserve,
    calculateVirtualizedRenderRange: () => ({ visible: viewport, rendered: { start: 9, end: 18 } }),
    resolveVirtualizedWindowRange: ({ currentRange, nextRange }) => {
      windows.push(currentRange);
      return nextRange;
    },
    getThreadLayoutAuditModelId: () => 1,
    Platform: { OS: "android" },
    loadedRef: { current: false },
    scrollActiveRef: { current: true },
    prioritizeJumpMountRef: { current: false },
    committedModelRef: { current: null },
    laidOutCoverageRef: { current: null },
    needsVirtualizedPreparation: () => false,
    FAST_BODY_PREPARATION_VELOCITY: 2,
    getReverseBodyPreparationOffset: (offset, height) => Math.max(0, offset - 1.5 * height),
    MAX_RENDERED_ITEMS: 96,
    areRangesEqual,
    requestedRangeRef: { current: visibleRangeRef.current },
    requestedMediaRangeRef: { current: mediaActiveRange },
    setVisibleRange: () => {
      rangeUpdates++;
    },
    setMediaActiveRange: (update) => {
      rangeUpdates++;
      mediaActiveRange = update;
    },
    mediaPriorities: {
      update: (range) => {
        mediaPriorityRange = range;
      },
    },
    setRetainedItemKeys: noop,
    setPreparationRevision: (update) => {
      preparationRevision = update(preparationRevision);
    },
  });
  const first = vm.runInContext(outputText, context);
  first();
  assert.equal(itemKeyReads, 8);
  assert.deepEqual(mediaPriorityRange, { start: 11, end: 15 });
  const nextWindow = { start: 9, end: 18 };
  visibleRangeRef.current = nextWindow;
  context.visibleRange = nextWindow;
  viewport = { start: 12, end: 18 };
  const second = vm.runInContext(outputText, context);
  second();
  assert.equal(second, first);
  assert.equal(rangeUpdates, 2, "同じ配置窓と画像範囲をReactに再送しない");
  assert.equal(itemKeyReads, 8, "同じ配置窓を保持する間は保持対象のキーを集め直さない");
  assert.deepEqual(mediaPriorityRange, { start: 15, end: 18 }, "配置窓が同じでも可視画像の優先度を更新する");
  assert.deepEqual(windows, [{ start: 0, end: 4 }, nextWindow]);
  const calculate = context.calculateVirtualizedRenderRange;
  context.calculateVirtualizedRenderRange = () => ({ visible: viewport, rendered: { start: 9, end: 19 } });
  second();
  context.calculateVirtualizedRenderRange = calculate;
  second();
  assert.equal(rangeUpdates, 4, "commit前に元の範囲へ戻っても途中の要求を上書きする");
  assert.deepEqual(context.requestedRangeRef.current, nextWindow);

  context.data[8] = { long: true };
  context.data[9] = { long: false };
  context.getItemMountCost = (item) => (item.long ? 4 : 1);
  context.loadedRef.current = true;
  context.committedModelRef.current = context.modelRef.current;
  context.scrollMotionRef.current.velocity = 1;
  logicalOffset = 1980;
  const prepare = vm.runInContext(outputText, context);
  prepare();
  assert.equal(preparationRevision, 0, "先読み位置が短いレスにある間は追加commitを要求しない");
  logicalOffset = 1950;
  prepare();
  prepare();
  assert.equal(preparationRevision, 1, "反転前から直前の長文の準備を一度だけ要求する");

  // 進行方向の余白が十分な間は、先読み候補が動いても配置窓にある画像を維持する。
  context.nativeRebasePendingRef = { current: false };
  context.continuousProgrammaticScrollRef.current = "autoScroll";
  context.calculateVirtualizedRenderRange = calculateVirtualizedRenderRange;
  context.resolveVirtualizedWindowRange = resolveVirtualizedWindowRange;
  context.setVisibleRange = (update) => {
    visibleRangeRef.current = update;
  };
  context.viewportHeightRef.current = 300;
  context.scrollMotionRef.current.velocity = 0.5;
  logicalOffset = 1210;
  const active = mediaActiveRange;
  prepare();
  assert.equal(mediaActiveRange, active);
  assert.deepEqual(mediaPriorityRange, { start: 15, end: 15 });
  context.continuousProgrammaticScrollRef.current = false;
  prepare();
  assert.equal(mediaActiveRange, active, "手動移動中も配置窓を維持する");
  context.continuousProgrammaticScrollRef.current = "navigation";
  prepare();
  assert.deepEqual(mediaActiveRange, { start: 11, end: 15 });

  context.continuousProgrammaticScrollRef.current = false;
  context.scrollMotionRef.current.velocity = 4;
  prepare();
  assert.deepEqual(mediaActiveRange, { start: 11, end: 23 }, "急加速で前方の余白が不足したら画像も先へ広げる");
  context.scrollMotionRef.current.velocity = -2;
  prepare();
  assert.deepEqual(mediaActiveRange, { start: 8, end: 15 }, "反転で後方の余白が不足したら画像も直ちに切り替える");
  assert.deepEqual(mediaPriorityRange, { start: 15, end: 15 });
});
