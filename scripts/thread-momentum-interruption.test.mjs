/** 指保持中の旧慣性通知が、一覧から親への経路を通してスクロール補正を起こさないことを検証する。 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import {
  resolveReadBoundaryMeasurement,
  resolveReadBoundaryTransitionOffset,
  resolveRefreshViewportOffset,
} from "../src/components/thread/visibleReadBoundary.ts";
import {
  createScrollGestureLifecycleState,
  reduceScrollGestureLifecycle,
} from "../src/functions/thread/scrollGestureLifecycle.ts";

const listText = await readFile(new URL("../src/components/thread/ThreadVirtualizedList.tsx", import.meta.url), "utf8");
const navigationText = await readFile(
  new URL("../src/components/thread/useThreadNavigation.tsx", import.meta.url),
  "utf8",
);

/** 実装のコールバックを取り出し、native通知と親の状態機械を同じテスト内で接続する。 */
function extract(text, predicate, select) {
  const source = ts.createSourceFile("screen.tsx", text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let found;
  const visit = (node) => {
    if (predicate(node)) found = select(node);
    ts.forEachChild(node, visit);
  };
  visit(source);
  assert.ok(found);
  return ts.transpileModule(`(${found.getText(source)})`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText;
}
const listCallback = extract(
  listText,
  (node) => ts.isJsxAttribute(node) && node.name.getText() === "onMomentumScrollEnd",
  (node) => node.initializer.expression,
);
const parentCallback = extract(
  navigationText,
  (node) => ts.isVariableDeclaration(node) && node.name.getText() === "handleThreadMomentumEnd",
  (node) => node.initializer.arguments[0],
);

/** リストと親の実コールバック間で補正回数を数える。 */
function createScenario(events, responseEnd = 9900) {
  const footerCorrections = [];
  const state = { current: createScrollGestureLifecycleState() };
  let corrections = 0;
  const finishUserScroll = () => {
    corrections++;
  };
  const dispatch = (event) => {
    const next = reduceScrollGestureLifecycle(state.current, event);
    state.current = next.state;
    for (const effect of next.effects) if (effect.type === "FINISH") finishUserScroll();
  };
  for (const event of events) dispatch(event);
  const noop = () => {};
  const parent = vm.runInNewContext(parentCallback, {
    scrollGestureLifecycleRef: state,
    dispatchScrollGestureEvent: dispatch,
    listRef: { current: { finishUserScroll, getResponseEndOffset: () => responseEnd } },
    PULL_UP_RESPONSE_END_TOLERANCE: 1,
    settlePullUpFooter: (immediate) => footerCorrections.push(immediate),
    handleListScrollEnd: noop,
  });
  const list = vm.runInNewContext(listCallback, {
    observeNativeContentHeight: noop,
    observeNativeScrollOffset: noop,
    publishNativeScrollPosition: noop,
    settleAtContentStart: noop,
    adjustScrollEvent: (event) => event,
    finishUserScroll,
    onMomentumScrollEnd: parent,
  });
  return {
    end: () => list({ nativeEvent: { contentSize: { height: 10000 }, contentOffset: { y: 190 } } }),
    corrections: () => corrections,
    footerCorrections,
  };
}
const begin = { type: "BEGIN", offset: 0, postedSessionId: null, pullUpEnabled: false };

test("指を置き直した後の旧慣性終了は、親の判定を迂回して補正しない", () => {
  const scenario = createScenario([
    begin,
    { type: "DRAG_END", offset: 100 },
    { type: "MOMENTUM_BEGIN" },
    { type: "TOUCH_START" },
  ]);
  scenario.end();
  assert.equal(scenario.corrections(), 0);
});

test("通常の慣性終了は一覧と親で二重に補正せず、一度だけ確定する", () => {
  const scenario = createScenario([begin, { type: "DRAG_END", offset: 100 }, { type: "MOMENTUM_BEGIN" }]);
  scenario.end();
  assert.equal(scenario.corrections(), 1);
});

test("指がない明示移動の終了は従来どおり補正を確定する", () => {
  const scenario = createScenario([]);
  scenario.end();
  assert.equal(scenario.corrections(), 1);
});

test("離指確定後の遅い慣性終了では、余白が再び開いた場合だけ収納する", () => {
  for (const [end, events, expected] of [
    [138, [], [true]],
    [189, [], []],
    [138, [{ type: "TOUCH_START" }], []],
  ]) {
    const scenario = createScenario(events, end);
    scenario.end();
    assert.deepEqual(scenario.footerCorrections, expected);
  }
});

test("スクロール開始のない指保持中も古い終了通知では補正しない", () => {
  const scenario = createScenario([{ type: "TOUCH_START" }]);
  scenario.end();
  assert.equal(scenario.corrections(), 0);
});

test("本文フリックで物理先頭に着いたら、先頭より上に出る高さ補正だけを即時に解除する", () => {
  const callback = extract(
    listText,
    (node) => ts.isVariableDeclaration(node) && node.name.getText() === "handleScroll",
    (node) => node.initializer.arguments[0],
  );
  const noop = () => {};
  const visual = [];
  const motion = [];
  let rangeUpdates = 0;
  const context = {
    Platform: { OS: "android" },
    supportsNativeScrollCorrection: true,
    initialScrollAlignment: undefined,
    CONTENT_START_TOLERANCE: 1,
    observeScrollMotion: (...args) => motion.push(args),
    webScrollCommand: null,
    scrollActiveRef: { current: true },
    loadedRef: { current: true },
    continuousProgrammaticScrollRef: { current: false },
    nativeRebasePendingRef: { current: true },
    anchorRequestRef: { current: null },
    observeNativeContentHeight: () => false,
    observeNativeScrollOffset: noop,
    publishNativeScrollPosition: noop,
    correctionDebtRef: { current: -80 },
    contentStartJumpPendingRef: { current: false },
    scheduleVisualCorrectionDebt: (...args) => visual.push(args),
    scheduleVisibleRangeUpdate: () => rangeUpdates++,
    scheduleAnchorSettlement: noop,
    onScroll: undefined,
  };
  const scroll = vm.runInNewContext(callback, context);
  const observe = (y) =>
    scroll({
      timeStamp: 1000,
      nativeEvent: { timestamp: 10, contentOffset: { y }, contentSize: { height: 9000 } },
    });
  observe(15);
  assert.deepEqual(visual, [], "途中の読書位置を動かさない");
  assert.deepEqual(motion, [[15, 10]], "本文の速度は通知のJS到着時刻に左右されない");
  context.continuousProgrammaticScrollRef.current = true;
  observe(0);
  assert.deepEqual(visual, [], "命令による移動は既存の補正に任せる");
  assert.deepEqual(motion, [[15, 10]], "配置命令の速度を、遅れて届いたnative座標で上書きしない");
  assert.equal(rangeUpdates, 1, "配置時に更新済みの窓はnative位置通知で更新し直さない");
  context.continuousProgrammaticScrollRef.current = false;
  observe(0);
  assert.deepEqual(visual, [[0, true]]);
  assert.equal(context.correctionDebtRef.current, 0);
  context.correctionDebtRef.current = 60;
  observe(0);
  assert.equal(context.correctionDebtRef.current, 60, "先頭に空白を作らない補正は維持する");
  assert.equal(visual.length, 1);
  context.initialScrollAlignment = "center";
  observe(0);
  assert.equal(context.correctionDebtRef.current, 0, "途中から開いたポップアップでは先頭のレスが隠れない");
  assert.deepEqual(visual.at(-1), [0, true]);
});

test("通常の連続移動は補正用stateを更新せず、補正要求と取消だけを一度ずつ渡す", () => {
  const callback = extract(
    listText,
    (node) => ts.isVariableDeclaration(node) && node.name.getText() === "recordNativeOffsetCommand",
    (node) => node.initializer.arguments[0],
  );
  const updates = [];
  const nativeRebaseOffsetRef = { current: 0 };
  const record = vm.runInNewContext(callback, {
    supportsNativeScrollCorrection: true,
    nativeCorrectionSequenceRef: { current: 0 },
    nativeRebasePendingRef: { current: false },
    nativeRebaseOffsetRef,
    setNativeCorrection: (value) => updates.push(value),
    nativeObservationFreshRef: { current: true },
    lastNativePhysicalOffsetRef: { current: 0 },
  });
  for (let offset = 0; offset < 100; offset++) record(offset);
  assert.equal(updates.length, 0);
  record(120, true);
  assert.equal(nativeRebaseOffsetRef.current, 120);
  assert.equal(updates.length, 1);
  assert.equal(updates[0].rebase, true);
  record(200);
  assert.equal(updates.length, 2);
  assert.equal(updates[1].rebase, false);
  assert.ok(updates[1].sequence > updates[0].sequence);
  for (let offset = 200; offset < 300; offset++) record(offset);
  assert.equal(updates.length, 2);
});

/** 実際の命令スクロールを取り出し、Fabric配置前のnative移動と範囲更新の予約を観測する。 */
function createScrollCommand({ platform = "android", supported = true, continuous = true, canAdvanceAutoScroll } = {}) {
  const events = [];
  const physicalOffsetRef = { current: 0 };
  const pendingHeaderLayouts = new Map();
  const debt = { current: 100 };
  const callback = extract(
    listText,
    (node) => ts.isVariableDeclaration(node) && node.name.getText() === "scrollToLogicalOffset",
    (node) => node.initializer.arguments[0],
  );
  const scroll = vm.runInNewContext(callback, {
    nativeAutoScroll: { stop() {} },
    modeSwitchPendingRef: { current: false },
    Platform: { OS: platform },
    supportsNativeScrollCorrection: supported,
    continuousProgrammaticScrollRef: { current: continuous },
    canAdvanceAutoScroll,
    pendingBoundaryLayoutsRef: { current: pendingHeaderLayouts },
    pendingItemContentCorrectionRef: { current: null },
    getLogicalContentHeight: () => 10000,
    viewportHeightRef: { current: 800 },
    CONTENT_START_TOLERANCE: 0.5,
    contentStartJumpPendingRef: { current: false },
    correctionDebtRef: debt,
    scheduleVisualCorrectionDebt: () => {},
    physicalOffsetRef,
    lastNativePhysicalOffsetRef: { current: 300 },
    recordNativeOffsetCommand: (offset, applyWithLayout, stopsMomentum) =>
      events.push({ type: "command", offset, applyWithLayout, stopsMomentum }),
    webScrollCommand:
      platform === "web"
        ? {
            begin: (target, observedOffset, animated) => events.push({ type: "web", target, observedOffset, animated }),
          }
        : null,
    scrollRef: { current: { scrollTo: (value) => events.push({ type: "native-before-layout", ...value }) } },
    scheduleVisibleRangeUpdate: (immediate) => events.push({ type: "range", immediate: immediate === true }),
  });
  return { scroll, events, physicalOffsetRef, pendingHeaderLayouts, debt };
}

test("自走では実測済みかつ配置済みの可視帯だけを直接送り、補正時は配置と同期する", () => {
  const callback = extract(
    listText,
    (node) => ts.isVariableDeclaration(node) && node.name.getText() === "canAdvanceAutoScroll",
    (node) => node.initializer.arguments[0],
  );
  const model = { indexAtOffset: (y) => Math.floor(y / 100), isRangeMeasured: () => true };
  const revision = { current: 1 };
  const coverage = {
    current: { getLaidOutRange: ({ start, end }) => (start === 4 && end === 12 ? { start, end } : null) },
  };
  const pendingLayoutStartRef = { current: Infinity };
  const layoutCommitFrameRef = { current: null };
  const canAdvanceAutoScroll = vm.runInNewContext(callback, {
    pendingLayoutStartRef,
    modelRef: { current: model },
    committedMeasurementRef: { current: { model, revision: 1 } },
    measuredLayoutRevisionRef: revision,
    viewportHeightRef: { current: 800 },
    lastNativePhysicalOffsetRef: { current: 300 },
    correctionDebtRef: { current: 100 },
    loadedRef: { current: true },
    scrollActiveRef: { current: false },
    anchorRequestRef: { current: null },
    layoutCommitFrameRef,
    laidOutCoverageRef: coverage,
    getThreadLayoutAuditModelId: () => 1,
  });
  const { scroll, events } = createScrollCommand({ canAdvanceAutoScroll });
  const send = (offset, synchronize = false) => {
    events.length = 0;
    scroll(offset, false, true, synchronize, "autoScroll");
    return events.find((event) => event.type === "command").applyWithLayout;
  };
  assert.equal(send(402), false);
  assert.equal(events.find((event) => event.type === "native-before-layout").y, 302);
  assert.equal(send(404, true), true);
  assert.equal(send(500), true, "次のセルが未配置");
  revision.current++;
  assert.equal(send(406), true, "実測高の反映待ち");
  pendingLayoutStartRef.current = 13;
  layoutCommitFrameRef.current = 1;
  assert.equal(send(408), false, "移動先の画面より下の実測だけなら進める");
  assert.equal(send(500), true, "変更セルが画面に入る前に同期する");
  pendingLayoutStartRef.current = 12;
  assert.equal(send(408), true, "画面下端のセルの変更を待つ");
  pendingLayoutStartRef.current = 0;
  assert.equal(send(408), true, "境界の補正は常に待つ");
  layoutCommitFrameRef.current = null;
  pendingLayoutStartRef.current = 13;
  assert.equal(send(408), false, "描画待ちでも画面より下だけなら進める");
  revision.current--;
  // 高さ800の画面をまたいでも、移動途中を含む4〜20番の全セルが配置済みなら連続移動できる。
  pendingLayoutStartRef.current = Infinity;
  coverage.current.getLaidOutRange = ({ start, end }) => (start === 4 && end === 20 ? { start, end } : null);
  assert.equal(canAdvanceAutoScroll(1200), false, "JSの一括移動は引き続き1画面未満");
  assert.equal(canAdvanceAutoScroll(1200, true), true);
  assert.equal(canAdvanceAutoScroll(1300, true), false, "着地点が未配置");
  revision.current++;
  pendingLayoutStartRef.current = 14;
  assert.equal(canAdvanceAutoScroll(1200, true), false, "途中に配置待ちのセルがある");
  revision.current--;
  model.isRangeMeasured = () => false;
  assert.equal(canAdvanceAutoScroll(1200, true), false);
  coverage.current.getLaidOutRange = ({ start, end }) => ({ start, end });
  assert.equal(send(408), true, "推定高だけでは直接移動しない");
});

test("Androidの連続バー移動は範囲を即時準備し、native移動をセル配置と同じcommitへ渡す", () => {
  const scenario = createScrollCommand();
  scenario.scroll(20000);
  assert.equal(scenario.physicalOffsetRef.current, 9100);
  assert.equal(
    scenario.events.some((event) => event.type === "native-before-layout"),
    false,
  );
  assert.deepEqual(
    scenario.events.find((event) => event.type === "command"),
    {
      type: "command",
      offset: 9100,
      applyWithLayout: true,
      stopsMomentum: false,
    },
  );
  assert.deepEqual(
    scenario.events.find((event) => event.type === "range"),
    { type: "range", immediate: true },
  );
});

test("通常ジャンプ・アニメーション・非対応APKとWebは既存の移動経路を維持する", () => {
  for (const [options, animated, reflect] of [
    [{ continuous: false }, false, true],
    [{ supported: false }, false, true],
    [{ platform: "web" }, false, true],
    [{}, true, true],
    [{ continuous: false }, false, false],
  ]) {
    const scenario = createScrollCommand(options);
    scenario.scroll(2000, animated, reflect);
    assert.deepEqual(
      scenario.events.find((event) => event.type === "web"),
      options.platform === "web" ? { type: "web", target: 1900, observedOffset: 300, animated } : undefined,
    );
    assert.equal(scenario.events.filter((event) => event.type === "native-before-layout").length, 1);
    assert.notEqual(scenario.events.find((event) => event.type === "command").applyWithLayout, true);
    assert.equal(
      scenario.events.some((event) => event.type === "range"),
      reflect,
    );
  }
});

test("既存の補正量より手前へ動く場合も、物理座標0への丸めで論理位置をずらさない", () => {
  const scenario = createScrollCommand();
  scenario.scroll(40, false, true, true);
  assert.equal(scenario.physicalOffsetRef.current + scenario.debt.current, 40);
  assert.equal(scenario.events.find((event) => event.type === "command").offset, 40);
});

test("更新による座標補正は、保留中のヘッダーの高さと本文の適用を既存の配置処理へ渡す", () => {
  const scenario = createScrollCommand();
  let applied = 0;
  scenario.pendingHeaderLayouts.set("response", { delta: 24, applyLayout: () => ++applied });
  scenario.scroll(1500, false, true, true, "layout");
  assert.equal(applied, 0);
  assert.equal(scenario.pendingHeaderLayouts.size, 1);
  scenario.scroll(800);
  assert.equal(applied, 1);
  assert.equal(scenario.pendingHeaderLayouts.size, 0);
});

test("モデルの描画準備後に利用者が操作した場合、古い下端への移動をcommitしない", () => {
  const apply = extract(
    listText,
    (node) =>
      ts.isCallExpression(node) &&
      node.expression.getText() === "useLayoutEffect" &&
      node.arguments[0]?.getText().includes("const modelChanged = committedModelRef.current !== model"),
    (node) => node.arguments[0],
  );
  const noop = () => {};
  const moves = [];
  const model = {
    heights: [700],
    length: 1,
    totalHeight: 700,
    indexForItemKey: () => 0,
    offsetForIndex: () => 0,
    getItemKey: () => "1",
  };
  const committedModelRef = { current: {} };
  const commit = vm.runInNewContext(apply, {
    contentReadyCacheKeysRef: { current: new Set() },
    committedModelRef,
    committedRetainedItemsResetKeyRef: { current: "normal" },
    modeSwitchPendingRef: { current: false },
    retainedItemsResetKey: "normal",
    model,
    modelRef: { current: {} },
    // データの描画を準備した時点では、更新後の下端をoffset 500へ移す予定だった。
    modelTransition: { anchorOffset: 500, refreshOffset: 500, readBoundaryOffset: null, buildDurationMs: 0 },
    // 次のcommitより先に新しいドラッグが始まり、現在位置とアンカーが変更済み。
    getLogicalOffset: () => 330,
    refreshViewportAnchorRef: { current: null },
    scrollActiveRef: { current: true },
    viewportHeightRef: { current: 200 },
    resolveRefreshViewportOffset,
    resolveReadBoundaryTransitionOffset,
    readBoundaryAnchor: undefined,
    readBoundaryAnchorRef: { current: undefined },
    measuredReadBoundaryRef: { current: undefined },
    resolveReadBoundaryMeasurement,
    getThreadLayoutAuditModelId: () => 1,
    traceThreadLayout: noop,
    invalidateResponseEndGeometry: noop,
    dispatchResponseEndEvent: noop,
    getResponseEndState: () => ({ modelRevision: 1 }),
    loadedRef: { current: true },
    loadInitialPosition: noop,
    anchorRequest: null,
    searchStartPending: false,
    invalidateAnchorSettlement: noop,
    isContentEndNavigationActive: () => false,
    scrollToLogicalOffset: (offset) => moves.push(offset),
    committedScrollToStartKeyRef: { current: null },
    scrollToStartKey: null,
    forceLayoutRevision: noop,
    updateVisibleRange: noop,
  });
  commit();
  assert.equal(committedModelRef.current, model);
  assert.deepEqual(moves, []);
});

test("バー末尾の配置待ち命令は、既読位置の観測値を希望座標へ置き換えずに適用する", () => {
  const scenario = createScrollCommand();
  scenario.scroll(20000, false, false);
  assert.equal(scenario.physicalOffsetRef.current, 0);
  assert.equal(
    scenario.events.some((event) => event.type === "native-before-layout"),
    false,
  );
  assert.equal(scenario.events.find((event) => event.type === "command").applyWithLayout, true);
  assert.deepEqual(
    scenario.events.find((event) => event.type === "range"),
    { type: "range", immediate: true },
  );
});

test("明示した末尾移動は連続操作でなくても配置と同期し、nativeの実位置だけを観測する", () => {
  const scenario = createScrollCommand({ continuous: false });
  scenario.scroll(20000, false, false, true);
  assert.equal(scenario.physicalOffsetRef.current, 0);
  assert.equal(
    scenario.events.some((event) => event.type === "native-before-layout"),
    false,
  );
  assert.equal(scenario.events.find((event) => event.type === "command").applyWithLayout, true);
  assert.equal(scenario.events.find((event) => event.type === "command").stopsMomentum, true);
  assert.deepEqual(
    scenario.events.find((event) => event.type === "range"),
    { type: "range", immediate: true },
  );
});

test("末尾命令の慣性停止をnativeへ渡し、通常の高さ補正では慣性を維持する", () => {
  const callback = extract(
    listText,
    (node) => ts.isVariableDeclaration(node) && node.name.getText() === "recordNativeOffsetCommand",
    (node) => node.initializer.arguments[0],
  );
  const updates = [];
  const record = vm.runInNewContext(callback, {
    supportsNativeScrollCorrection: true,
    nativeCorrectionSequenceRef: { current: 0 },
    nativeRebasePendingRef: { current: false },
    nativeRebaseOffsetRef: { current: 0 },
    setNativeCorrection: (value) => updates.push(value),
    nativeObservationFreshRef: { current: true },
    lastNativePhysicalOffsetRef: { current: 300 },
  });
  record(9000, true, true);
  assert.equal(updates[0].stopsMomentum, true, "末尾移動で旧フリックが座標を戻さない");
  record(350, true);
  assert.equal(updates[1].stopsMomentum, false, "高さ補正は既存の慣性を止めない");
  record(400);
  assert.equal(updates[2].stopsMomentum, false, "取消後に慣性停止を持ち越さない");
  const props = extract(
    listText,
    (node) => ts.isJsxAttribute(node) && node.name.getText() === "correctionStopsMomentum",
    (node) => node.initializer.expression,
  );
  for (const command of updates)
    assert.equal(
      vm.runInNewContext(props, { nativeCorrection: command, checkMountedThumbViewport: false }),
      command.stopsMomentum,
    );
  assert.equal(vm.runInNewContext(props, { nativeCorrection: updates[1], checkMountedThumbViewport: true }), true);
});

test("配置同期を要求してもWeb・旧APK・アニメーションでは従来の命令を送る", () => {
  for (const [options, animated] of [
    [{ platform: "web", continuous: false }, false],
    [{ supported: false, continuous: false }, false],
    [{ continuous: false }, true],
  ]) {
    const scenario = createScrollCommand(options);
    scenario.scroll(2000, animated, false, true);
    assert.equal(scenario.events.filter((event) => event.type === "native-before-layout").length, 1);
    assert.notEqual(scenario.events.find((event) => event.type === "command").applyWithLayout, true);
  }
});

test("遅れたnative通知が届いても連続移動の描画窓は同じcommitの命令座標へ合わせる", () => {
  const offset = extract(
    listText,
    (node) => ts.isVariableDeclaration(node) && node.name.getText() === "currentOffset",
    (node) => node.initializer,
  );
  for (const continuous of [true, false]) {
    const result = vm.runInNewContext(offset, {
      continuousProgrammaticScrollRef: { current: continuous },
      nativeCorrection: { rebase: true, offset: 3000 },
      correctionDebtRef: { current: 100 },
      getLogicalOffset: () => 1100,
    });
    assert.equal(result, continuous ? 3100 : 1100);
  }
});

test("末尾追従の要求がある間だけスクロール位置と寸法世代を状態機械へ渡す", () => {
  let active = false;
  const events = [];
  const responseEndRevisionRef = { current: 0 };
  const runtime = {
    useCallback: (fn) => fn,
    responseEndRevisionRef,
    isContentEndNavigationActive: () => active,
    getResponseEndState: () => ({ modelRevision: 2 }),
    dispatchResponseEndEvent: (event) => events.push(event.type),
    correctionDebtRef: { current: 0 },
    nativeScrollRevisionRef: { current: 3 },
  };
  const loadCallback = (name) =>
    vm.runInNewContext(
      extract(
        listText,
        (node) => ts.isVariableDeclaration(node) && node.name.getText() === name,
        (node) => node.initializer,
      ),
      runtime,
    );
  const observe = loadCallback("publishNativeScrollPosition");
  const invalidate = loadCallback("invalidateResponseEndGeometry");
  observe(20);
  invalidate();
  assert.equal(responseEndRevisionRef.current, 1, "要求がなくても実寸の世代は更新する");
  assert.deepEqual(events, []);
  active = true;
  observe(30);
  invalidate();
  assert.deepEqual(events, ["NATIVE_SCROLL", "LAYOUT_INVALIDATED"]);
});

/** 実装中のメソッドだけを実行し、native未到達時の終端処理を観測する。 */
function extractMethod(name) {
  const source = ts.createSourceFile("list.tsx", listText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let method;
  const visit = (node) => {
    if (ts.isMethodDeclaration(node) && node.name.getText(source) === name) method = node;
    ts.forEachChild(node, visit);
  };
  visit(source);
  assert.ok(method);
  return ts.transpileModule(`({${method.getText(source)}}).${name}`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText;
}

test("自走の配置同期では先読みを止めず、つまみへ移った時だけ保留する", () => {
  const continuousProgrammaticScrollRef = { current: false };
  const scroll = vm.runInNewContext(extractMethod("scrollToOffset"), {
    continuousProgrammaticScrollRef,
    prioritizeJumpMountRef: { current: false },
    scrollMotionRef: { current: null },
    physicalOffsetRef: { current: 0 },
    interruptContentEndNavigation() {},
    cancelEndpointJumpRender() {},
    observeScrollMotion() {},
    scrollToLogicalOffset() {},
    performance: { now: () => 0 },
  });
  const active = extract(
    listText,
    (node) => ts.isVariableDeclaration(node) && node.name.getText() === "deferOffscreenPreparation",
    (node) => node.initializer.arguments[1],
  );
  const shouldDefer = () =>
    vm.runInNewContext(active, {
      continuousProgrammaticScrollRef,
      Platform: { OS: "android" },
      supportsNativeScrollCorrection: true,
      nativeCorrection: { rebase: true },
      anchorRequest: null,
      endpointJumpRender: null,
      isModelTransition: false,
    });
  scroll({ offset: 500, continuous: true, source: "autoScroll" });
  assert.equal(continuousProgrammaticScrollRef.current, "autoScroll");
  assert.equal(shouldDefer(), false);
  scroll({ offset: 4200, continuous: true });
  assert.equal(shouldDefer(), true);
  scroll({ offset: 400 });
  assert.equal(shouldDefer(), false);
});

/** 先頭確定の実メソッドを取り出し、離指時の移動と描画窓の順序を検証する。 */
function createStartCommand({ platform = "android", supported = true, lastNativeOffset = 50000, fresh = true } = {}) {
  const events = [];
  const continuous = { current: false };
  const callback = vm.runInNewContext(extractMethod("scrollToStart"), {
    Platform: { OS: platform },
    supportsNativeScrollCorrection: supported,
    continuousProgrammaticScrollRef: continuous,
    prioritizeJumpMountRef: { current: true },
    scrollMotionRef: { current: null },
    physicalOffsetRef: { current: 50000 },
    interruptContentEndNavigation: () => {},
    beginEndpointJumpRender: () => events.push("partial-endpoint-window"),
    cancelEndpointJumpRender: () => events.push("full-viewport-window"),
    scrollToContentStart: (animated, reflect) => events.push({ animated, reflect }),
    lastNativePhysicalOffsetRef: { current: lastNativeOffset },
    nativeObservationFreshRef: { current: fresh },
    CONTENT_START_TOLERANCE: 1,
    settleAtContentStart: () => events.push("settled-before-native"),
  });
  return { callback, events, continuous };
}

test("バー離指の先頭確定も配置と同時に動かし、先頭2件だけの窓や旧命令への取消を挟まない", () => {
  const scenario = createStartCommand();
  scenario.callback({ continuous: true });
  assert.equal(scenario.continuous.current, "navigation");
  assert.deepEqual(scenario.events, ["full-viewport-window", { animated: false, reflect: true }]);
});

test("通常の先頭ジャンプ・アニメーション・旧APKとWebは既存の先頭経路を使う", () => {
  for (const [options, params] of [
    [{}, undefined],
    [{}, { continuous: true, animated: true }],
    [{ supported: false }, { continuous: true }],
    [{ platform: "web" }, { continuous: true }],
  ]) {
    const scenario = createStartCommand(options);
    scenario.callback(params);
    assert.equal(scenario.continuous.current, false);
    assert.equal(scenario.events[0], "partial-endpoint-window");
    assert.equal(scenario.events[1].reflect, false);
    assert.equal(scenario.events.includes("settled-before-native"), false);
  }
});

test("古い座標0の通知で、配置待ちの先頭命令を完了扱いして取り消さない", () => {
  const pending = createStartCommand({ lastNativeOffset: 0, fresh: false });
  pending.callback({ continuous: true });
  assert.equal(pending.events.includes("settled-before-native"), false);
  const arrived = createStartCommand({ lastNativeOffset: 0, fresh: true });
  arrived.callback({ continuous: true });
  assert.equal(arrived.events.includes("settled-before-native"), true);
});

test("バーの末尾確定は全viewportを準備し、到達確認には実際のnative座標を使う", () => {
  for (const [platform, supported, owner, atomic] of [
    ["android", true, "scrollbar", true],
    ["android", true, "latest-jump", false],
    ["android", false, "scrollbar", false],
    ["web", true, "scrollbar", false],
  ]) {
    const events = [];
    const continuous = { current: true };
    const request = extract(
      listText,
      (node) => ts.isVariableDeclaration(node) && node.name.getText() === "requestContentEnd",
      (node) => node.initializer.arguments[0],
    );
    const callback = vm.runInNewContext(request, {
      refreshViewportAnchorRef: { current: null },
      Platform: { OS: platform },
      supportsNativeScrollCorrection: supported,
      continuousProgrammaticScrollRef: continuous,
      prioritizeJumpMountRef: { current: true },
      nextResponseEndRequestId: () => 1,
      getResponseEndGeometry: () => ({ navigationGeometry: { endOffset: 9000 } }),
      traceThreadLayout: () => {},
      isExplicitEndpointJumpOwner: () => true,
      beginEndpointJumpRender: () => events.push("partial-endpoint-window"),
      cancelEndpointJumpRender: () => events.push("full-viewport-window"),
      dispatchResponseEndEvent: (event) => events.push(event),
      getResponseEndState: () => ({ modelRevision: 1 }),
      nativeObservationFreshRef: { current: false },
      lastNativePhysicalOffsetRef: { current: 500 },
      correctionDebtRef: { current: 100 },
      nativeScrollRevisionRef: { current: 2 },
    });
    assert.equal(callback(owner), 1);
    assert.equal(continuous.current, atomic ? "navigation" : false);
    assert.equal(events[0], atomic ? "full-viewport-window" : "partial-endpoint-window");
    assert.equal(events[1].nativeOffset, 600);
    assert.equal(events[1].nativeObservationFresh, false);
    assert.equal(events[1].owner, owner);
  }
});

test("つまみ操作の配置を優先しても古い補正は再適用せず、新しい取消と自走を受け付ける", async () => {
  const source = await readFile(
    new URL("../src/components/thread/useNativeScrollCorrection.ts", import.meta.url),
    "utf8",
  );
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  const state = [];
  let cursor = 0;
  let changes = 0;
  let unsubscribe;
  const hooks = {
    useCallback: (callback) => callback,
    useState(initial) {
      const index = cursor++;
      state[index] ??= typeof initial === "function" ? initial() : initial;
      return [
        state[index],
        (value) => {
          state[index] = value;
        },
      ];
    },
    useSyncExternalStore(subscribe, read) {
      unsubscribe ??= subscribe(() => {
        changes++;
      });
      return read();
    },
  };
  const exports = {};
  vm.runInNewContext(outputText, { exports, require: () => hooks });
  const mode = { current: false };
  const render = () => {
    cursor = 0;
    return exports.useNativeScrollCorrection(mode);
  };
  const [, submit] = render();
  const issue = (sequence, rebase = true) => submit({ sequence, rebase, offset: sequence * 100, stopsMomentum: true });
  issue(1);
  mode.current = "navigation";
  issue(2);
  assert.equal(changes, 1);
  assert.equal(render()[0].sequence, 2);
  issue(3, false);
  assert.equal(render()[0].rebase, false);
  mode.current = "autoScroll";
  issue(4);
  assert.equal(render()[0].sequence, 4);
  assert.equal(changes, 1);
  unsubscribe();
  mode.current = "navigation";
  issue(5);
  assert.equal(changes, 1);
});
