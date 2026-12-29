/** 実スクロール通知の処理を実行し、要求窓が変わらなくても実配置不足を補充へ接続する。 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import * as boards from "../src/functions/board/boardVirtualizedList.ts";
import * as preparation from "../src/functions/thread/virtualizedPreparation.ts";
import * as ranges from "../src/functions/thread/virtualizedRenderRange.ts";
import { loadTypeScriptModule } from "./helpers/loadTypeScriptModule.mjs";

const { createBoardItemMeasurements } = loadTypeScriptModule(
  new URL("../src/functions/board/boardItemMeasurements.ts", import.meta.url),
);

/** JSX・nativeの外部境界を除き、本番コールバックの処理全体を実行する。 */
function loadCallback(path, name, context) {
  const source = ts.createSourceFile(
    path,
    readFileSync(new URL(path, import.meta.url), "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  let initializer;
  function visit(node) {
    if (ts.isVariableDeclaration(node) && node.name.getText(source) === name)
      initializer ??= node.initializer.getText(source);
    ts.forEachChild(node, visit);
  }
  visit(source);
  assert.ok(initializer);
  return vm.runInNewContext(
    ts.transpileModule(`(${initializer})`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText,
    { useCallback: (fn) => fn, performance: { now: () => 200 }, ...context },
  );
}

test("板・スレッド一覧は要求窓に余裕があっても実配置不足で補充し、同じ可視帯の通知を重複要求しない", () => {
  const layout = boards.createBoardVirtualizedLayout(
    Array.from({ length: 100 }, (_, i) => String(i)),
    new Map(),
    () => 50,
  );
  const currentRange = boards.getBoardVirtualizedRange(layout, 1000, 800, { before: 400, after: 2820 });
  const indices = new Set(Array.from({ length: 16 }, (_, i) => 20 + i));
  let revisions = 0,
    retained = 0;
  const context = {
    ...boards,
    ...ranges,
    ...preparation,
    Platform: { OS: "android" },
    layout,
    viewportHeight: 800,
    items: Array.from({ length: 100 }),
    OVERSCAN_DISTANCE: 420,
    nativeDragging: { get: () => false },
    scrollbarBusyRef: { current: false },
    scrollActiveRef: { current: true },
    scrollMotionRef: { current: { offset: 1200, time: 100, velocity: 1 } },
    scrollOffsetRef: { current: 1200 },
    correctionDebtRef: { current: 0 },
    renderRangeRef: { current: currentRange },
    renderModelRef: { current: { id: 1 } },
    preparationRequestRef: { current: { start: -1, end: -1, direction: 0, modelId: -1 } },
    laidOutCoverageRef: {
      current: { getLaidOutRange: (visible) => preparation.findContiguousLaidOutRange(indices, visible, 100) },
    },
    coverageSource: { getSnapshot: () => [] },
    lastTracedVisibleRangeRef: { current: { start: -1, end: -1 } },
    rangeRequestIdRef: { current: 0 },
    isThreadLayoutTraceEnabled: () => false,
    traceThreadLayout: () => {},
    setScrollRevision: () => revisions++,
    retainVisibleItems: () => retained++,
  };
  const callback = loadCallback("../src/components/home/BoardVirtualizedList.tsx", "updateScrollOffset", context);
  callback(1201, 101);
  assert.equal(context.renderRangeRef.current, currentRange, "要求窓の端には十分な余裕がある");
  assert.equal(revisions, 1, "実配置不足から一覧の補充更新を要求する");
  callback(1202, 102);
  assert.equal(revisions, 1);
  assert.equal(retained, 1);
});

test("レス一覧は自走中も配置不足を補い、つまみ操作とモデル変更中は補充を保留する", () => {
  let offset = 5101,
    revisions = 0,
    emittedRange;
  const model = {
    length: 100,
    heights: Array(100).fill(100),
    offsetForIndex: (index) => index * 100,
    indexAtOffset: (value) => Math.min(99, Math.floor(value / 100)),
    getItemKey: String,
  };
  const currentRange = ranges.calculateVirtualizedRenderRange({
    beforeItemLimit: 56,
    drawDistance: 420,
    drawDistanceBefore: 400,
    drawDistanceAfter: 2820,
    indexAtOffset: model.indexAtOffset,
    itemCount: 100,
    logicalOffset: 5000,
    maxRenderedItems: 96,
    viewportHeight: 800,
  }).rendered;
  const indices = new Set(Array.from({ length: 9 }, (_, i) => 50 + i));
  const context = {
    ...ranges,
    ...preparation,
    Platform: { OS: "android" },
    drawDistance: 420,
    MAX_RENDERED_ITEMS: 96,
    FAST_BODY_PREPARATION_VELOCITY: 2,
    data: Array.from({ length: 100 }, (_, index) => ({ index })),
    getItemMountCost: () => 2,
    mayRenderItemBodyInChunks: (item) => model.heights[item.index] > 800,
    modelRef: { current: model },
    committedModelRef: { current: model },
    loadedRef: { current: true },
    viewportHeightRef: { current: 800 },
    scrollMotionRef: { current: { velocity: 1 } },
    scrollActiveRef: { current: true },
    continuousProgrammaticScrollRef: { current: false },
    nativeRebasePendingRef: { current: false },
    nativeRebaseOffsetRef: { current: 7200 },
    correctionDebtRef: { current: 0 },
    anchorRequestRef: { current: null },
    endpointJumpRenderRef: { current: null },
    prioritizeJumpMountRef: { current: false },
    retainedItemsResetPendingRef: { current: false },
    visibleRange: currentRange,
    visibleRangeRef: { current: currentRange },
    preparationRequestRef: { current: { range: ranges.EMPTY_VIRTUALIZED_RENDER_RANGE, direction: 0, modelId: -1 } },
    longBodyPreparationRef: { current: { modelId: -1, index: -1, step: -1 } },
    reverseBodyPreparationRef: { current: { modelId: -1, index: -1 } },
    getReverseBodyPreparationOffset: (offset, height) => Math.max(0, offset - 1.5 * height),
    laidOutCoverageRef: {
      current: { getLaidOutRange: (visible) => preparation.findContiguousLaidOutRange(indices, visible, 100) },
    },
    getThreadLayoutAuditModelId: () => 1,
    getLogicalOffset: () => offset,
    getMediaRange: (range) => range,
    mayRenderItemMedia: undefined,
    EMPTY_RANGE: ranges.EMPTY_VIRTUALIZED_RENDER_RANGE,
    setPreparationRevision: () => revisions++,
    requestedRangeRef: { current: currentRange },
    requestedMediaRangeRef: { current: ranges.EMPTY_VIRTUALIZED_RENDER_RANGE },
    setVisibleRange: () => {},
    setMediaActiveRange: () => {},
    mediaPriorities: { update: () => {} },
    setRetainedItemKeys: () => {},
    emitViewableItems: (range) => (emittedRange = range),
  };
  const callback = loadCallback("../src/components/thread/ThreadVirtualizedList.tsx", "updateVisibleRange", context);
  callback();
  assert.equal(revisions, 1);
  offset = 5102;
  callback();
  assert.equal(revisions, 1, "同じ可視帯の補充要求は繰り返さない");
  offset = 5301;
  context.continuousProgrammaticScrollRef.current = "navigation";
  context.nativeRebasePendingRef.current = true;
  callback();
  assert.equal(revisions, 1);
  assert.equal(emittedRange.start, 72, "古いnative座標で移動先の描画範囲を巻き戻さない");
  context.continuousProgrammaticScrollRef.current = false;
  context.committedModelRef.current = {};
  callback();
  assert.equal(revisions, 1);
  assert.equal(emittedRange.start, 53, "連続移動の終了後は実際のスクロール座標を使う");

  // 同じ位置でつまみから自走に移る。画面内はすべて配置済みだが、次の行が未配置。
  context.committedModelRef.current = model;
  context.nativeRebasePendingRef.current = false;
  context.scrollActiveRef.current = false;
  context.continuousProgrammaticScrollRef.current = "navigation";
  for (let i = 59; i <= 61; i++) indices.add(i);
  callback();
  assert.equal(revisions, 1, "つまみ移動は表示範囲だけを優先する");
  context.continuousProgrammaticScrollRef.current = "autoScroll";
  callback();
  assert.equal(revisions, 2, "自走は次のセルが画面に入る前に補充する");
  callback();
  assert.equal(revisions, 2, "同じ可視帯の自走で補充を繰り返さない");
  context.continuousProgrammaticScrollRef.current = false;
  context.scrollActiveRef.current = true;

  model.heights[53] = 3200;
  model.offsetForIndex = (index) => index * 100 + (index > 53 ? 3100 : 0);
  model.indexAtOffset = (value) =>
    value < 5300 ? Math.floor(value / 100) : Math.max(53, Math.floor((value - 3100) / 100));
  context.laidOutCoverageRef.current.getLaidOutRange = () => ({ start: 0, end: 99 });
  context.scrollMotionRef.current.velocity = 4;
  offset = 5400;
  callback();
  assert.equal(revisions, 3, "先読み中の長文へ最初に入った時に本文を準備する");
  offset = 5520;
  callback();
  assert.equal(revisions, 3, "同じ長文の同じ半画面内では再描画を増やさない");
  offset = 5740;
  callback();
  assert.equal(revisions, 4, "セルが変わらない長文でも半画面先へ本文を準備する");
  offset = 5000;
  callback();
  offset = 5510;
  callback();
  assert.equal(revisions, 5, "長文から離れた後は、前回より手前へ戻っても本文を準備する");
});

test("両方のスクロールで進行側の配置公開だけを最大半画面早める", () => {
  const context = {
    modelRef: { current: { indexAtOffset: (offset) => Math.floor(offset / 100) } },
    getLogicalOffset: () => 1000,
    viewportHeightRef: { current: 800 },
    scrollMotionRef: { current: { velocity: 100 } },
    scrollActiveRef: { current: false },
    continuousProgrammaticScrollRef: { current: false },
  };
  const getRange = loadCallback(
    "../src/components/thread/ThreadVirtualizedList.tsx",
    "getCoveragePriorityRange",
    context,
  );
  assert.deepEqual({ ...getRange() }, { start: 10, end: 17 });
  context.scrollActiveRef.current = true;
  assert.deepEqual({ ...getRange() }, { start: 10, end: 21 });
  context.scrollActiveRef.current = false;
  context.continuousProgrammaticScrollRef.current = "navigation";
  context.scrollMotionRef.current.velocity = -100;
  assert.deepEqual({ ...getRange() }, { start: 6, end: 17 });
});

test("安定したホーム行通知が最新世代と実測を読み、保持行の重複通知を二重補正しない", () => {
  const initial = {
    modelId: 1,
    keys: ["a", "b"],
    layout: { heights: [50, 60], offsets: [0, 50], totalHeight: 110 },
    measuredHeights: new Map(),
  };
  const observer = createBoardItemMeasurements(initial);
  let measured = new Map(),
    reconciles = 0;
  const context = {
    ...boards,
    liveLayoutRef: { current: initial },
    measurementsRef: { current: observer },
    scrollbarBusyRef: { current: false },
    physicalScrollOffsetRef: { current: 0 },
    searchStartPending: false,
    correctionDebtRef: { current: 0 },
    scrollOffsetRef: { current: 150 },
    reconcileAfterMeasurementRef: { current: () => reconciles++ },
    setCorrectionDebt: () => {},
    measurementBatchRef: {
      current: {
        enqueue: (key, _modelId, height) => {
          measured = new Map(measured).set(key, height);
        },
      },
    },
  };
  const callback = loadCallback("../src/components/home/BoardVirtualizedList.tsx", "onItemLayout", context);
  const event = (height) => ({ nativeEvent: { layout: { height } } });
  callback("a", 0, 1, event(70));
  callback("a", 0, 1, event(70));
  assert.equal(context.correctionDebtRef.current, 20);
  assert.equal(reconciles, 0, "高さのMap反映前には補正を描画へ渡さない");
  observer.commit({ ...initial, measuredHeights: measured });
  callback("a", 0, 1, event(80));
  assert.equal(context.correctionDebtRef.current, 30);
  observer.commit({ ...initial, modelId: 2, keys: ["b", "a"], measuredHeights: measured });
  callback("a", 0, 1, event(100));
  assert.equal(context.correctionDebtRef.current, 30);
  callback("a", 1, 2, event(90));
  assert.equal(measured.get("a"), 90);
  assert.equal(context.correctionDebtRef.current, 40, "同じキーの保存済み実測80との差10だけ補正する");
});

test("バーの準備中は表示中の実位置を補正の基準にし、遠い移動先への原点補正を発行しない", () => {
  const initial = {
    modelId: 1,
    keys: ["a", "b"],
    layout: boards.createBoardVirtualizedLayout(["a", "b"], new Map(), () => 50),
    measuredHeights: new Map(),
  };
  const observer = createBoardItemMeasurements(initial);
  let reconciles = 0;
  let flushes = 0;
  const microtasks = [];
  const context = {
    ...boards,
    liveLayoutRef: { current: initial },
    measurementsRef: { current: observer },
    scrollbarBusyRef: { current: true },
    physicalScrollOffsetRef: { current: 0 },
    correctionDebtRef: { current: 0 },
    scrollOffsetRef: { current: 4000 },
    reconcileAfterMeasurementRef: { current: () => reconciles++ },
    setCorrectionDebt() {},
    measurementBatchRef: {
      current: {
        enqueue() {},
        flush() {
          flushes++;
        },
      },
    },
    measurementFlushQueuedRef: { current: false },
    queueMicrotask: (fn) => microtasks.push(fn),
  };
  const measure = loadCallback("../src/components/home/BoardVirtualizedList.tsx", "onItemLayout", context);
  measure("b", 1, 1, { nativeEvent: { layout: { height: 65 } } });
  assert.equal(context.correctionDebtRef.current, 0, "移動先より上でも、今の画面より下の計測では原点を動かさない");
  context.physicalScrollOffsetRef.current = 80;
  measure("b", 1, 1, { nativeEvent: { layout: { height: 70 } } });
  assert.equal(context.correctionDebtRef.current, 0, "画面上端に一部見えている行の開始位置を保つ");
  measure("a", 0, 1, { nativeEvent: { layout: { height: 80 } } });
  assert.equal(context.correctionDebtRef.current, 30);
  assert.equal(microtasks.length, 1, "同じJS処理の計測を1回だけ確定する");
  assert.equal(flushes, 0);
  microtasks[0]();
  assert.equal(flushes, 1);
  assert.equal(context.measurementFlushQueuedRef.current, false);
  const frames = [];
  const schedule = loadCallback("../src/components/home/BoardVirtualizedList.tsx", "scheduleCorrectionReconcile", {
    scrollActiveRef: { current: false },
    scrollbarBusyRef: context.scrollbarBusyRef,
    correctionFrameRef: { current: null },
    requestAnimationFrame: (fn) => {
      frames.push(fn);
      return 1;
    },
    reconcileCorrectionDebt: () => reconciles++,
  });
  schedule();
  assert.equal(frames.length, 0, "通常スクロール終了用の命令でバーの準備待ちを迂回しない");
});

test("対応Androidの原点解除はFabric描画前の絶対位置へ渡し、古い配置へ命令スクロールしない", () => {
  let rebase = { sequence: 3, offset: 0 },
    debtState = 30;
  const moves = [];
  const context = {
    correctionFrameRef: { current: null },
    cancelAnimationFrame() {},
    scrollActiveRef: { current: false },
    scrollbarBusyRef: { current: false },
    correctionDebtRef: { current: 30 },
    scrollbar: { maxScrollOffset: 5000 },
    physicalScrollOffsetRef: { current: 1500 },
    scrollOffsetRef: { current: 1500 },
    setCorrectionDebt: (value) => {
      debtState = value;
    },
    Platform: { OS: "android" },
    supportsNativeScrollCorrection: true,
    setNativeRebase: (update) => {
      rebase = update(rebase);
    },
    scrollRef: { current: { scrollTo: (value) => moves.push(value) } },
  };
  const reconcile = loadCallback("../src/components/home/BoardVirtualizedList.tsx", "reconcileCorrectionDebt", context);
  reconcile();
  assert.equal(debtState, 0);
  assert.equal(context.scrollOffsetRef.current, 1530);
  assert.deepEqual(JSON.parse(JSON.stringify(rebase)), { sequence: 4, offset: 1530, relative: false });
  assert.deepEqual(moves, []);
  context.scrollbarBusyRef.current = true;
  context.correctionDebtRef.current = 50;
  reconcile();
  assert.equal(context.correctionDebtRef.current, 50);
  assert.equal(rebase.sequence, 4);
});

test("実測Mapと描画補正は同じバッチ確定で反映し、計測時には旧配置をずらさない", () => {
  const path = "../src/components/home/BoardVirtualizedList.tsx";
  const source = ts.createSourceFile(
    path,
    readFileSync(new URL(path, import.meta.url), "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  let callback;
  function visit(node) {
    if (ts.isCallExpression(node) && node.expression.getText(source) === "createBoardMeasurementBatch") {
      callback = node.arguments[0].properties
        .find((property) => property.name?.getText(source) === "commit")
        .initializer.getText(source);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  assert.ok(callback);
  let heights = new Map([["a", 50]]),
    debt = 0;
  const events = [];
  const commit = vm.runInNewContext(
    ts.transpileModule(`(${callback})`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText,
    {
      supportsNativeMomentumScrollCorrection: false,
      correctionDebtRef: { current: 20 },
      setMeasuredHeights: (update) => {
        heights = update(heights);
        events.push("height");
      },
      setCorrectionDebt: (value) => {
        debt = value;
        events.push("debt");
      },
      reconcileAfterMeasurementRef: { current: () => events.push("reconcile") },
    },
  );
  commit(new Map([["a", 70]]));
  assert.equal(heights.get("a"), 70);
  assert.equal(debt, 20);
  assert.deepEqual(events, ["height", "debt", "reconcile"]);
});

test("バー準備中の実表示は先読み予算で欠けず、補正で下端に増えた行も直ちに保持する", () => {
  const path = "../src/components/home/BoardVirtualizedList.tsx";
  const context = {
    ...boards,
    searchStartPending: false,
    layout: boards.createBoardVirtualizedLayout(
      Array.from({ length: 4000 }, (_, i) => String(i)),
      new Map(),
      () => 50,
    ),
    physicalScrollOffsetRef: { current: 0 },
    correctionDebt: 239,
    viewportHeight: 1000,
    scrollbarBusy: true,
    scrollbarBusyRef: { current: true },
    nativeDragging: { get: () => true },
    requestedRenderRanges: [
      { start: 0, end: 19 },
      { start: 3000, end: 3019 },
    ],
    items: Array(4000),
  };
  context.currentOffset = context.physicalScrollOffsetRef.current + context.correctionDebt;
  context.resetOffset = null;
  context.physicalVisibleRange = loadCallback(path, "physicalVisibleRange", context);
  const protectedRanges = loadCallback(path, "protectedRenderRanges", context);
  for (let i = context.physicalVisibleRange.start; i < context.physicalVisibleRange.end; i++) {
    assert.ok(
      protectedRanges.some((range) => range.start <= i && range.end >= i),
      `実表示の行${i}が必要`,
    );
  }
  assert.ok(
    protectedRanges.reduce((n, range) => n + range.end - range.start + 1, 0) < 60,
    "離れた先まで4000行を埋めない",
  );
  context.scrollbarBusy = false;
  assert.deepEqual(
    JSON.parse(JSON.stringify(loadCallback(path, "protectedRenderRanges", context))),
    JSON.parse(JSON.stringify(protectedRanges)),
    "本文操作でも実表示帯を保持する",
  );
});

test("一覧検索の新しい結果は旧スクロール位置と保持行を混ぜず先頭を描く", () => {
  const path = "../src/components/home/BoardVirtualizedList.tsx";
  const context = {
    ...boards,
    searchStartPending: true,
    scrollOffsetRef: { current: 150000 },
    physicalScrollOffsetRef: { current: 150000 },
    correctionDebt: 30,
    viewportHeight: 1000,
    deferScrollbarPreparation: false,
    adaptiveDistance: { before: 420, after: 420 },
    retainedItemKeys: ["3000"],
    itemIndexByKey: new Map([["3000", 3000]]),
    layout: boards.createBoardVirtualizedLayout(
      Array.from({ length: 4000 }, (_, i) => String(i)),
      new Map(),
      () => 50,
    ),
  };
  context.currentOffset = context.physicalScrollOffsetRef.current + context.correctionDebt;
  context.replacementOffset = context.currentOffset;
  context.resetOffset = loadCallback(path, "resetOffset", context);
  context.renderOffset = loadCallback(path, "renderOffset", context);
  assert.equal(context.renderOffset, 0);
  assert.equal(loadCallback(path, "desiredRange", context).start, 0);
  assert.equal(loadCallback(path, "physicalVisibleRange", context).start, 0);
  assert.equal(loadCallback(path, "retainedRanges", context).length, 0);
});

test("静止時から85%画面の高速フリックを先読み帯に含め、速度連動時も逆側を1画面保つ", () => {
  const context = {
    ...ranges,
    OVERSCAN_DISTANCE: 420,
    HOME_SCROLL_RESERVE_VIEWPORTS: boards.HOME_SCROLL_RESERVE_VIEWPORTS,
    viewportHeight: 1000,
    scrollMotionRef: { current: { velocity: 0 } },
  };
  const path = "../src/components/home/BoardVirtualizedList.tsx";
  const stationary = loadCallback(path, "adaptiveDistance", context);
  assert.equal(stationary.after, 1500);
  assert.equal(stationary.before, 1500);
  assert.ok(stationary.after >= context.viewportHeight * 0.85);
  context.scrollMotionRef.current.velocity = 100;
  const fast = loadCallback(path, "adaptiveDistance", context);
  assert.equal(fast.after, 4500);
  assert.equal(fast.before, 1000);
});

test("バー連続移動は可視帯を一度に描画し、終了時は120ms待たずフリック用の先読みへ戻す", () => {
  const context = {
    ...boards,
    layout: boards.createBoardVirtualizedLayout(
      Array.from({ length: 4000 }, (_, i) => String(i)),
      new Map(),
      () => 50,
    ),
    scrollOffsetRef: { current: 150000 },
    renderOffset: 150000,
    viewportHeight: 1000,
    deferScrollbarPreparation: true,
    scrollbarBusyRef: { current: true },
    scrollbarPreparationIdle: true,
    scrollActiveRef: { current: false },
    HOME_SCROLL_RESERVE_VIEWPORTS: boards.HOME_SCROLL_RESERVE_VIEWPORTS,
    OVERSCAN_DISTANCE: 420,
    adaptiveDistance: { before: 1500, after: 1500 },
  };
  const requested = loadCallback("../src/components/home/BoardVirtualizedList.tsx", "desiredRange", context);
  assert.ok(requested.start <= 3000);
  assert.ok(requested.end >= 3020, "可視行は分割して待たせない");
  assert.ok(requested.end - requested.start <= 21, "次の遠い指位置で捨てる画面外の行を生成しない");
  context.scrollbarBusyRef.current = false;
  context.deferScrollbarPreparation = loadCallback(
    "../src/components/home/BoardVirtualizedList.tsx",
    "deferScrollbarPreparation",
    context,
  );
  assert.equal(context.deferScrollbarPreparation, false, "終了したバーのタイマーは先読みを止めない");
  const idle = loadCallback("../src/components/home/BoardVirtualizedList.tsx", "desiredRange", context);
  assert.ok(idle.start <= 2970 && idle.end >= 3050, "静止後は両方向のフリックに備える");
});

test("バー操作では古い画面外行の保持を8件へ収め、本文スクロールの保持予算は維持する", () => {
  let retained = Array.from({ length: 120 }, (_, index) => String(index));
  const context = {
    ...ranges,
    items: Array.from({ length: 4000 }, (_, index) => ({ key: String(index) })),
    itemIndexByKey: new Map(Array.from({ length: 4000 }, (_, index) => [String(index), index])),
    layout: { heights: Array(4000).fill(50) },
    viewportHeight: 1000,
    scrollbarBusyRef: { current: true },
    RETAINED_VIEWPORT_BUDGET: 8,
    RETAINED_ITEM_LIMIT: 120,
    SCROLLBAR_RETAINED_VIEWPORT_BUDGET: 2,
    SCROLLBAR_RETAINED_ITEM_LIMIT: 8,
    setRetainedItemKeys: (update) => (retained = update(retained)),
  };
  const retain = loadCallback("../src/components/home/BoardVirtualizedList.tsx", "retainVisibleItems", context);
  retain({ start: 3000, end: 3020 });
  assert.equal(retained.length, 8);
  assert.ok(
    retained.every((key) => Number(key) >= 3000),
    "古い画面の行をドラッグ中に更新し続けない",
  );
  context.scrollbarBusyRef.current = false;
  retain({ start: 3020, end: 3040 });
  assert.equal(retained.length, 28, "通常の再利用を8行へ制限しない");
});

test("対応APKの本文計測は補正を溜めず差分を同じcommitへ渡し、バー準備中と旧APKでは従来の保持を続ける", () => {
  const path = "../src/components/home/BoardVirtualizedList.tsx";
  const source = ts.createSourceFile(
    path,
    readFileSync(new URL(path, import.meta.url), "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  let callback;
  function visit(node) {
    if (ts.isCallExpression(node) && node.expression.getText(source) === "createBoardMeasurementBatch") {
      callback = node.arguments[0].properties
        .find((property) => property.name?.getText(source) === "commit")
        .initializer.getText(source);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  for (const supported of [false, true])
    for (const busy of [false, true])
      for (const delta of [-60, 20]) {
        let state = delta,
          rebase = { sequence: 4, offset: 0, relative: false },
          reconciles = 0;
        const context = {
          supportsNativeMomentumScrollCorrection: supported,
          scrollbarBusyRef: { current: busy },
          correctionDebtRef: { current: delta },
          physicalScrollOffsetRef: { current: 1000 },
          scrollOffsetRef: { current: 1000 },
          setMeasuredHeights: (update) => update(new Map()),
          setCorrectionDebt: (value) => {
            state = value;
          },
          setNativeRebase: (update) => {
            rebase = update(rebase);
          },
          queueNativeRelativeRebase: (offset) => {
            rebase = { sequence: rebase.sequence + 1, offset, relative: true };
          },
          reconcileAfterMeasurementRef: { current: () => reconciles++ },
        };
        const commit = vm.runInNewContext(
          ts.transpileModule(`(${callback})`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText,
          context,
        );
        commit(new Map([["a", 70]]));
        const relative = supported && !busy;
        assert.equal(context.correctionDebtRef.current, relative ? 0 : delta);
        assert.equal(context.physicalScrollOffsetRef.current, relative ? 1000 + delta : 1000);
        assert.equal(context.scrollOffsetRef.current, relative ? 1000 + delta : 1000);
        assert.equal(state, relative ? 0 : delta);
        assert.equal(rebase.relative, relative);
        assert.equal(rebase.offset, relative ? delta : 0);
        assert.equal(reconciles, relative ? 0 : 1);
      }
});
