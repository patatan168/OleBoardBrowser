/** 本番の高さ補正・ヘッダー計測を実行し、通知順序や重複による位置ずれを検証する。 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import {
  captureRefreshViewportAnchor,
  matchesReadBoundary,
  resolveRefreshViewportOffset,
  resolveVisibleReadBoundary,
} from "../src/components/thread/visibleReadBoundary.ts";
import { calculateAsciiArtLayout } from "../src/functions/thread/asciiArtLayoutCore.ts";
import {
  prepareVirtualizedScrollTarget,
  refineVisibleItemEstimates,
} from "../src/functions/thread/refineVisibleItemEstimates.ts";
import { getResponseBodyLayoutWidth } from "../src/functions/thread/responseBodyLayoutWidth.ts";
import {
  createResponseLayoutTestContent,
  DEFAULT_RESPONSE_LAYOUT_TEST_OPTIONS,
} from "../src/functions/thread/responseLayoutTestData.ts";
import { getTextarAdvanceRatio } from "../src/functions/thread/textarAdvance.ts";
import { getThreadScrollbarDragDistance } from "../src/functions/thread/threadScrollbar.ts";
import { getInitialItemViewPosition, getPopupMountRange } from "../src/functions/thread/virtualizedRenderRange.ts";
import { loadProjectModule } from "./helpers/loadProjectModule.mjs";

const listSource = await readFile(
  new URL("../src/components/thread/ThreadVirtualizedList.tsx", import.meta.url),
  "utf8",
);
const cellSource = await readFile(
  new URL("../src/components/thread/StabilizedItemContainer.tsx", import.meta.url),
  "utf8",
);
const aaSource = await readFile(new URL("../src/components/thread/AsciiArtText.tsx", import.meta.url), "utf8");
const getAsciiArtLayout = (body, width, fontSize) =>
  calculateAsciiArtLayout(body, width, getTextarAdvanceRatio, fontSize);

/** 本番のコールバックを取り出し、nativeイベントと次フレームの間の状態を検証する。 */
function loadItemLayoutCallback(context, callbackName = "handleItemLayout", sourceText = listSource) {
  const source = ts.createSourceFile("list.tsx", sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let initializer;
  const visit = (node) => {
    if (ts.isVariableDeclaration(node) && node.name.getText(source) === callbackName) {
      initializer = node.initializer.getText(source);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  assert.ok(initializer);
  const { outputText } = ts.transpileModule(`(() => { const callback = ${initializer}; return callback; })();`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  });
  return vm.runInNewContext(outputText, {
    initialScrollAlignment: undefined,
    initialLoadNotifiedRef: { current: false },
    searchStartPending: false,
    Platform: { OS: "web" },
    isThreadLayoutTraceEnabled: () => false,
    contentReadyCacheKeysRef: { current: { has: () => true } },
    scheduleInitialReadiness() {},
    getVisibleReadBoundary: () => null,
    pendingBoundaryLayoutsRef: { current: new Map() },
    matchesReadBoundary,
    ...context,
  });
}

test("末尾要求中の追記・高さ変更は開始座標より最新の末尾を先に描き、実測待ちの循環を防ぐ", () => {
  const context = {
    pendingInitialOffset: null,
    requestedAnchorOffset: null,
    endpointJumpRender: { phase: 0, targetOffset: 1700 },
    requestedContentEndOffset: 4200,
    isModelTransition: true,
    modelTransition: { anchorOffset: 120 },
    currentOffset: 0,
  };
  assert.equal(loadItemLayoutCallback(context, "transitionOffset"), 4200);
  context.requestedContentEndOffset = null;
  assert.equal(loadItemLayoutCallback(context, "transitionOffset"), 1700, "先頭移動は端点座標を維持する");
  context.requestedAnchorOffset = 800;
  context.requestedContentEndOffset = 4200;
  assert.equal(loadItemLayoutCallback(context, "transitionOffset"), 800, "明示したレスアンカーを優先する");
});

test("検索開始は旧位置と末尾追従を描かず、最初のcommitから先頭のセルを準備する", () => {
  const context = {
    usesAtomicCellPlacement: false,
    searchStartPending: true,
    pendingInitialOffset: null,
    requestedAnchorOffset: null,
    requestedContentEndOffset: 9000,
    endpointJumpRender: { phase: 0, targetOffset: 9000 },
    isModelTransition: true,
    modelTransition: { anchorOffset: 4000 },
    currentOffset: 6000,
  };
  assert.equal(loadItemLayoutCallback(context, "transitionOffset"), 0);
  assert.equal(loadItemLayoutCallback(context, "suppressItemPositionTransition"), true);
});

test("補正解除後のサイズ通知を遅れたscrollの旧寸法で上書きせず、末尾の実可動域を保つ", () => {
  const nativeContentHeightRef = { current: 0 };
  let invalidations = 0;
  const observe = loadItemLayoutCallback(
    {
      useCallback: (fn) => fn,
      nativeContentHeightRef,
      invalidateResponseEndGeometry: () => invalidations++,
    },
    "observeNativeContentHeight",
  );
  assert.equal(observe(1991.5, true), true, "サイズ通知前だけscrollで初期化できる");
  assert.equal(observe(2000), true, "原点補正を解除した実寸を反映する");
  assert.equal(observe(1991.5, true), false, "旧補正座標の通知を捨てる");
  assert.equal(nativeContentHeightRef.current - 800, 1200, "末尾1200への到達を妨げない");
  assert.equal(invalidations, 2);
  assert.equal(observe(1500), true, "実際の縮小はサイズ通知で反映する");
  assert.equal(observe(2000, true), false, "縮小後も古い大きなscroll寸法へ戻さない");
  assert.equal(nativeContentHeightRef.current, 1500);
});

test("末尾追従中は停止後の遅延実測も即時配置し、通常閲覧へ戻ると補間を許可する", () => {
  const navigation = { current: { requestId: 1, status: "seeking" } };
  const context = {
    useCallback: (fn) => fn,
    usesAtomicCellPlacement: false,
    getResponseEndState: () => navigation.current,
    initialPositionTransitionsReady: true,
    scrollActiveRef: { current: false },
    isModelTransition: false,
    model: { fixedHeightAdjustmentChangedFromPrevious: false },
    itemPositionTransitionSuppressionRef: { current: false },
  };
  context.isContentEndNavigationActive = loadItemLayoutCallback(context, "isContentEndNavigationActive");
  for (const status of ["seeking", "settled"]) {
    navigation.current.status = status;
    assert.equal(loadItemLayoutCallback(context, "suppressItemPositionTransition"), true, status);
  }
  navigation.current = { requestId: null, status: "idle" };
  assert.equal(loadItemLayoutCallback(context, "suppressItemPositionTransition"), false);
  context.usesAtomicCellPlacement = true;
  assert.equal(
    loadItemLayoutCallback(context, "suppressItemPositionTransition"),
    true,
    "Fabricの直接配置は補間を使わない",
  );
});

for (const active of [true, false]) {
  test(`どんぐり・AAの連続実測後も次フレーム前の表示アンカーを固定する（操作中=${active}）`, () => {
    const heights = [100, 400, 100, 500, 100, 100];
    const anchorIndex = 4;
    const physicalOffset = 1100;
    const debt = { current: 0 };
    let visualDebt = 0;
    let commitPending = false;
    const anchorTop = () => heights.slice(0, anchorIndex).reduce((a, b) => a + b, 0);
    const screenPosition = () => anchorTop() - visualDebt - physicalOffset;
    const initialPosition = screenPosition();
    const callback = loadItemLayoutCallback({
      useCallback: (fn) => fn,
      rememberMeasuredHeight: () => {},
      modelRef: {
        current: {
          heights,
          indexForItemKey: Number,
          getCacheKey: String,
          getItemKey: String,
          indexAtOffset: () => anchorIndex,
          isRangeLayoutObserved: () => false,
          isRangeMeasured: () => false,
          update: (index, height) => {
            const delta = height - heights[index];
            heights[index] = height;
            return delta;
          },
        },
      },
      measuredLayoutRevisionRef: { current: 0 },
      pendingItemContentCorrectionRef: { current: null },
      getLogicalOffset: () => physicalOffset + debt.current,
      getRefreshViewportOffset: () => null,
      onItemLayoutMeasured: undefined,
      invalidateResponseEndGeometry: () => {},
      invalidateAnchorSettlement: () => {},
      isContentEndNavigationActive: () => false,
      updateResponseEndNavigationLayout: () => {},
      traceThreadLayout: () => {},
      getThreadLayoutAuditModelId: () => 1,
      scrollActiveRef: { current: active },
      correctionDebtRef: debt,
      itemPositionTransitionSuppressionRef: { current: false },
      scheduleVisualCorrectionDebt: (value, immediate) => {
        assert.equal(immediate, true);
        visualDebt = value;
      },
      scheduleMeasuredLayoutCommit: () => {
        commitPending = true;
      },
    });
    // ヘッダーの折返し、AA縮小、別AAの拡大が同じフレーム内で続く。
    for (const [index, height] of [
      [0, 120],
      [1, 180],
      [2, 120],
      [3, 650],
    ]) {
      callback(String(index), String(index), { nativeEvent: { layout: { height } } });
      assert.equal(screenPosition(), initialPosition);
      assert.equal(commitPending, true);
    }
    const previousDebt = debt.current;
    callback("5", "5", { nativeEvent: { layout: { height: 300 } } });
    assert.equal(debt.current, previousDebt, "画面より下の実測はアンカーを補正しない");
  });
}

/** 本文とセル外寸の実測順序を入れ替え、画面上端付近での二重補正も再現する。 */
function createHeaderCorrectionRuntime(physicalOffset = 285) {
  const heights = [100, 200, 100];
  const debt = { current: 0 };
  const pending = { current: null };
  const frames = [];
  const model = {
    heights,
    get totalHeight() {
      return heights.reduce((a, b) => a + b, 0);
    },
    indexForItemKey: Number,
    getCacheKey: String,
    getItemKey: String,
    offsetForIndex: (index) => heights.slice(0, index).reduce((a, b) => a + b, 0),
    indexAtOffset(offset) {
      let top = 0;
      for (let i = 0; i < heights.length; i++) {
        top += heights[i];
        if (offset < top) return i;
      }
      return heights.length - 1;
    },
    isRangeLayoutObserved: () => true,
    isRangeMeasured: () => true,
    getStableHeight: (index) => heights[index],
    update(index, height) {
      const delta = height - heights[index];
      heights[index] = height;
      return delta;
    },
  };
  const context = {
    useCallback: (fn) => fn,
    requestAnimationFrame: (fn) => {
      frames.push(fn);
      return frames.length;
    },
    keyExtractor: (item) => item.key,
    rememberMeasuredHeight: () => {},
    modelRef: { current: model },
    refreshViewportAnchorRef: { current: null },
    getRefreshViewportOffset: () => null,
    correctionDebtRef: debt,
    pendingItemContentCorrectionRef: pending,
    scheduleMeasuredLayoutCommitRef: { current: null },
    layoutCommitFrameRef: { current: null },
    pendingLayoutStartRef: { current: Infinity },
    physicalOffsetRef: { current: physicalOffset },
    correctionDebtVisualRef: { current: 0 },
    correctionDebtVisualTargetRef: { current: 0 },
    initialPositionTransitionsReadyRef: { current: true },
    initialLoadNotifiedRef: { current: true },
    loadedRef: { current: true },
    anchorRequestRef: { current: null },
    measuredLayoutRevisionRef: { current: 0 },
    committedMeasurementRef: { current: null },
    scrollActiveRef: { current: false },
    continuousProgrammaticScrollRef: { current: false },
    itemPositionTransitionSuppressionRef: { current: false },
    getLogicalOffset: () => physicalOffset + debt.current,
    onItemLayoutMeasured: undefined,
    onContentSizeChange: undefined,
    onResponseContentSizeChange: undefined,
    invalidateResponseEndGeometry: () => {},
    invalidateAnchorSettlement: () => {},
    isContentEndNavigationActive: () => false,
    updateResponseEndNavigationLayout: () => {},
    updateVisibleRange: () => {},
    getLogicalContentHeight: () => model.totalHeight,
    traceThreadLayout: () => {},
    getThreadLayoutAuditModelId: () => 1,
    forceLayoutRevision: () => {},
    CONTENT_BOTTOM_PADDING: 0,
    shouldApplyVisualCorrectionImmediately: () => false,
    scheduleVisualCorrectionDebt(value, immediate) {
      assert.equal(immediate, true);
      context.correctionDebtVisualRef.current = value;
      context.correctionDebtVisualTargetRef.current = value;
    },
  };
  context.scheduleMeasuredLayoutCommit = loadItemLayoutCallback(context, "scheduleMeasuredLayoutCommit");
  context.scheduleMeasuredLayoutCommitRef.current = context.scheduleMeasuredLayoutCommit;
  return {
    context,
    debt,
    model,
    pending,
    content: loadItemLayoutCallback(context, "preserveVisibleItemContentPosition"),
    item: loadItemLayoutCallback(context),
    flush: () => {
      while (frames.length) frames.shift()();
    },
  };
}

for (const delta of [-24, 24]) {
  for (const bodyFirst of [false, true]) {
    test(`更新ヘッダー差分${delta}pxを1回だけ補正する（本文実測が先=${bodyFirst}）`, () => {
      const runtime = createHeaderCorrectionRuntime(295);
      const content = () => runtime.content("1", 40, 40 + delta, 160);
      const item = () => runtime.item("1", "1", { nativeEvent: { layout: { height: 200 + delta } } });
      if (bodyFirst) {
        content();
        item();
      } else {
        item();
        content();
      }
      // 同じフレームに画面より上の別レスも20px伸びる。
      runtime.item("0", "0", { nativeEvent: { layout: { height: 120 } } });
      runtime.flush();
      assert.equal(runtime.debt.current, delta + 20);
      const bodyPoint = runtime.model.offsetForIndex(1) + 40 + delta + 155;
      assert.equal(bodyPoint - runtime.context.correctionDebtVisualRef.current - 295, 0);
      runtime.flush();
      assert.equal(runtime.debt.current, delta + 20);
    });
  }
}

test("本文より上・別セル・初期配置前・明示アンカー移動中はヘッダー補正しない", () => {
  const runtime = createHeaderCorrectionRuntime(120);
  runtime.content("1", 40, 64, 160);
  runtime.content("2", 40, 64, 160);
  assert.equal(runtime.pending.current, null);
  runtime.context.loadedRef.current = false;
  runtime.content("1", 0, 24, 200);
  runtime.context.loadedRef.current = true;
  runtime.context.anchorRequestRef.current = { id: 1 };
  runtime.content("1", 0, 24, 200);
  assert.equal(runtime.pending.current, null);
});

test("連続ヘッダー変更を集約し、commit前の明示移動には補正を持ち越さない", () => {
  const runtime = createHeaderCorrectionRuntime();
  runtime.content("1", 40, 64, 160);
  runtime.content("1", 64, 76, 160);
  assert.equal(runtime.pending.current.bodyDelta, 36);
  runtime.context.anchorRequestRef.current = { id: 1 };
  runtime.flush();
  assert.equal(runtime.debt.current, 0);
  assert.equal(runtime.pending.current, null);
});

const responsePartsSource = await readFile(
  new URL("../src/components/thread/ResponseItem.tsx", import.meta.url),
  "utf8",
);

/** 実際のヘッダーTextのonLayoutを使い、本文が先に動かないことを検証する。 */
function loadHeaderTextLayout(context) {
  const source = ts.createSourceFile("parts.tsx", responsePartsSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let callback;
  const visit = (node) => {
    if (ts.isJsxAttribute(node) && node.name.getText(source) === "onHeightChange") {
      const expression = node.initializer?.expression;
      if (expression?.getText(source).includes("const previousHeader =")) callback = expression.getText(source);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  assert.ok(callback);
  const onHeightChange = vm.runInNewContext(
    ts.transpileModule(`(${callback});`, {
      compilerOptions: { target: ts.ScriptTarget.ES2022 },
    }).outputText,
    {
      Platform: { OS: "web" },
      pendingHeaderTextLayoutRef: { current: null },
      headerMeasurementKey: "header",
      handleHeaderContentReady() {},
      ...context,
    },
  );
  return (event) => onHeightChange(event.nativeEvent.layout.height);
}

for (const delta of [-24, 24]) {
  test(`ヘッダーの実測高・本文補正・後続セル位置を同じcommitで反映する（差分=${delta}）`, () => {
    const runtime = createHeaderCorrectionRuntime(295);
    const header = { current: { key: "header", height: 30 } };
    const body = { current: { body: "本文", responseNumber: 1, width: 300, layout: { y: 40, height: 160 } } };
    let commits = 0;
    const onLayout = loadHeaderTextLayout({
      headerTextLayoutRef: header,
      headerLayoutKey: "header",
      committedHeaderMeasurementKeyRef: { current: "header" },
      previousBodyLayoutRef: body,
      displayBody: "本文",
      item: { index: 1 },
      responseBodyWidth: 300,
      setHeaderLayoutRevision: () => {
        commits += 1;
      },
      onBodyLayout: (index, next, previous, applyLayout) =>
        runtime.content(String(index), previous.y, next.y, previous.height, applyLayout),
    });
    onLayout({ nativeEvent: { layout: { height: 30 + delta } } });
    assert.equal(header.current.height, 30);
    assert.equal(body.current.layout.y, 40);
    assert.equal(runtime.debt.current, 0);
    const nextCellBefore = runtime.model.offsetForIndex(2);
    runtime.flush();
    assert.equal(header.current.height, 30 + delta);
    assert.equal(body.current.layout.y, 40 + delta);
    assert.equal(runtime.debt.current, delta);
    assert.equal(runtime.model.offsetForIndex(2) - runtime.debt.current, nextCellBefore);
    assert.equal(commits, 1);
    runtime.item("1", "1", { nativeEvent: { layout: { height: 200 + delta } } });
    runtime.flush();
    assert.equal(runtime.debt.current, delta);
  });
}

test("同じフレームの実測は最も手前の変更位置を保持し、境界補正を優先する", () => {
  const { context, item } = createHeaderCorrectionRuntime(80);
  item("1", "1", { nativeEvent: { layout: { height: 240 } } });
  assert.equal(context.pendingLayoutStartRef.current, 1);
  context.scheduleMeasuredLayoutCommit(4);
  assert.equal(context.pendingLayoutStartRef.current, 1);
  context.scheduleMeasuredLayoutCommit();
  context.scheduleMeasuredLayoutCommit(2);
  assert.equal(context.pendingLayoutStartRef.current, 0);
});

test("スクロールで最新の実測高を配置済みなら、予約した再描画を省いて寸法を通知する", () => {
  const runtime = createHeaderCorrectionRuntime(80);
  const { context, model } = runtime;
  let renders = 0;
  const totals = [];
  context.forceLayoutRevision = () => renders++;
  context.onResponseContentSizeChange = (height) => totals.push(height);
  context.scrollActiveRef.current = true;
  context.scheduleMeasuredLayoutCommit = loadItemLayoutCallback(context, "scheduleMeasuredLayoutCommit");
  const item = loadItemLayoutCallback(context);
  const measure = (height) => item("1", "1", { nativeEvent: { layout: { height } } });

  measure(240);
  context.committedMeasurementRef.current = { model, revision: context.measuredLayoutRevisionRef.current };
  runtime.flush();
  assert.equal(renders, 0);
  assert.deepEqual(totals, [model.totalHeight]);

  measure(250);
  runtime.flush();
  assert.equal(renders, 1, "最後のcommitより後に届いた実測は描画を要求する");
  assert.equal(totals.at(-1), model.totalHeight);
});

test("同じ高さの再通知では、確定済みのセルだけ補正の計算を省く", () => {
  const runtime = createHeaderCorrectionRuntime();
  const { context, model } = runtime;
  const height = model.heights[1];
  const event = { nativeEvent: { layout: { height } } };
  runtime.item("1", "1", event);
  assert.equal(context.measuredLayoutRevisionRef.current, 0);
  model.getStableHeight = () => undefined;
  runtime.item("1", "1", event);
  assert.equal(context.measuredLayoutRevisionRef.current, 1, "旧モデルから引き継いだ暫定高は実測で確定する");
  runtime.item("1", "old-width", event);
  assert.equal(context.measuredLayoutRevisionRef.current, 1, "表示条件が違う計測は現在のモデルへ適用しない");
});

test("更新後は画面下端のセルまでの実測差分を同じ配置へ反映する", () => {
  const runtime = createHeaderCorrectionRuntime(80);
  const anchor = captureRefreshViewportAnchor(runtime.model, undefined, 80, 180);
  runtime.context.refreshViewportAnchorRef.current = anchor;
  runtime.context.getRefreshViewportOffset = () => resolveRefreshViewportOffset(runtime.model, undefined, anchor, 180);
  runtime.context.scheduleVisualCorrectionDebt = (value, immediate) => {
    if (value !== runtime.context.correctionDebtVisualRef.current) assert.equal(immediate, true);
    runtime.context.correctionDebtVisualRef.current = value;
    runtime.context.correctionDebtVisualTargetRef.current = value;
  };
  runtime.context.pendingBoundaryLayoutsRef = { current: new Map() };
  runtime.context.scheduleMeasuredLayoutCommit = loadItemLayoutCallback(
    runtime.context,
    "scheduleMeasuredLayoutCommit",
  );
  runtime.context.scheduleMeasuredLayoutCommitRef.current = runtime.context.scheduleMeasuredLayoutCommit;
  const measureItem = loadItemLayoutCallback(runtime.context);
  const changeHeader = loadItemLayoutCallback(runtime.context, "preserveVisibleItemContentPosition");
  const measure = (index, height) => measureItem(String(index), String(index), { nativeEvent: { layout: { height } } });

  measure(0, 120);
  let applied = false;
  changeHeader("1", 40, 64, 150, () => {
    applied = true;
    return true;
  });
  assert.equal(applied, false);
  runtime.flush();
  assert.equal(applied, true);
  // 上にあるセルと下端自身の変更は1回ずつ、画面より下にあるセルの実測差分は適用しない。
  measure(1, 224);
  measure(2, 180);
  runtime.flush();
  assert.equal(runtime.debt.current, 44);
  assert.equal(runtime.context.getRefreshViewportOffset(), 124);
});

test("次のヘッダー表示条件に切り替わると、保留済みの旧寸法を画面下端の補正に使わない", () => {
  const runtime = createHeaderCorrectionRuntime(80);
  const anchor = captureRefreshViewportAnchor(runtime.model, undefined, 80, 180);
  runtime.context.refreshViewportAnchorRef.current = anchor;
  runtime.context.getRefreshViewportOffset = () => resolveRefreshViewportOffset(runtime.model, undefined, anchor, 180);
  runtime.context.pendingBoundaryLayoutsRef = { current: new Map() };
  runtime.context.scheduleMeasuredLayoutCommitRef.current = loadItemLayoutCallback(
    runtime.context,
    "scheduleMeasuredLayoutCommit",
  );
  const handlePosition = loadItemLayoutCallback(runtime.context, "preserveVisibleItemContentPosition");
  const header = { current: { key: "header", height: 30 } };
  const currentKey = { current: "header" };
  const onLayout = loadHeaderTextLayout({
    headerTextLayoutRef: header,
    headerLayoutKey: "header",
    committedHeaderMeasurementKeyRef: currentKey,
    previousBodyLayoutRef: { current: { body: "本文", responseNumber: 1, width: 300, layout: { y: 40, height: 160 } } },
    displayBody: "本文",
    item: { index: 1 },
    responseBodyWidth: 300,
    setHeaderLayoutRevision: () => assert.fail("古いヘッダーを適用した"),
    onBodyLayout: (index, next, previous, applyLayout) =>
      handlePosition(String(index), previous.y, next.y, previous.height, applyLayout),
  });
  onLayout({ nativeEvent: { layout: { height: 54 } } });
  currentKey.current = "new-header";
  runtime.flush();
  assert.equal(runtime.model.heights[1], 200);
  assert.equal(runtime.debt.current, 0);
});

test("既読線の実測は、線を含む後続レスの外寸通知とどちらが先でも下端を一度だけ補正する", () => {
  for (const markerFirst of [true, false]) {
    const runtime = createHeaderCorrectionRuntime(156);
    const marker = { itemKey: "2", edge: "start", height: 36 };
    const anchor = captureRefreshViewportAnchor(runtime.model, marker, 156, 180);
    runtime.context.refreshViewportAnchorRef.current = anchor;
    runtime.context.readBoundaryAnchorRef = { current: marker };
    runtime.context.measuredReadBoundaryRef = { current: undefined };
    runtime.context.getRefreshViewportOffset = () =>
      resolveRefreshViewportOffset(
        runtime.model,
        runtime.context.measuredReadBoundaryRef.current ?? marker,
        anchor,
        180,
      );
    runtime.context.scheduleVisualCorrectionDebt = (value, immediate) => {
      if (value !== runtime.context.correctionDebtVisualRef.current) assert.equal(immediate, true);
      runtime.context.correctionDebtVisualRef.current = value;
      runtime.context.correctionDebtVisualTargetRef.current = value;
    };
    runtime.context.scheduleMeasuredLayoutCommit = loadItemLayoutCallback(
      runtime.context,
      "scheduleMeasuredLayoutCommit",
    );
    runtime.context.scheduleMeasuredLayoutCommitRef.current = runtime.context.scheduleMeasuredLayoutCommit;
    const report = loadItemLayoutCallback(runtime.context, "reportReadBoundaryHeight");
    const measure = loadItemLayoutCallback(runtime.context);
    const reportMarker = () => report({ ...marker, height: 48 });
    const reportCell = () => measure("2", "2", { nativeEvent: { layout: { height: 112 } } });
    for (const event of markerFirst ? [reportMarker, reportCell] : [reportCell, reportMarker]) event();
    runtime.flush();
    assert.equal(runtime.debt.current, 12);
    assert.equal(runtime.context.getRefreshViewportOffset(), 168);
    reportMarker();
    report({ itemKey: "1", edge: "end", height: 60 });
    assert.equal(runtime.debt.current, 12);
  }
});

test("初回マスク中も、重複・連続するヘッダー実測の既読線補正を二重に加算しない", () => {
  const runtime = createHeaderCorrectionRuntime(50);
  runtime.context.initialLoadNotifiedRef.current = false;
  runtime.context.getVisibleReadBoundary = () => ({ index: 2, includeItem: false });
  runtime.context.pendingBoundaryLayoutsRef = { current: new Map() };
  runtime.context.scheduleMeasuredLayoutCommitRef.current = loadItemLayoutCallback(
    runtime.context,
    "scheduleMeasuredLayoutCommit",
  );
  const content = loadItemLayoutCallback(runtime.context, "preserveVisibleItemContentPosition");
  const header = { current: { key: "header", height: 30 } };
  const body = { current: { body: "本文", responseNumber: 1, width: 300, layout: { y: 40, height: 160 } } };
  const onLayout = loadHeaderTextLayout({
    headerTextLayoutRef: header,
    headerLayoutKey: "header",
    committedHeaderMeasurementKeyRef: { current: "header" },
    previousBodyLayoutRef: body,
    displayBody: "本文",
    item: { index: 1 },
    responseBodyWidth: 300,
    setHeaderLayoutRevision() {},
    onBodyLayout: (index, next, previous, applyLayout) =>
      content(String(index), previous.y, next.y, previous.height, applyLayout),
  });
  const before = runtime.model.offsetForIndex(2);
  for (const height of [54, 54, 78, 78]) onLayout({ nativeEvent: { layout: { height } } });
  runtime.flush();
  assert.equal(header.current.height, 78);
  assert.equal(body.current.layout.y, 88);
  assert.equal(runtime.debt.current, 48);
  assert.equal(runtime.model.offsetForIndex(2) - runtime.debt.current, before);
});

test("補正不要または明示移動で補正を中断してもヘッダーの高さ変更は完了する", () => {
  const runtime = createHeaderCorrectionRuntime(120);
  let applied = 0;
  runtime.content("1", 40, 64, 160, () => {
    applied += 1;
  });
  assert.equal(applied, 1);
  runtime.content("1", 0, 24, 200, () => {
    applied += 1;
  });
  runtime.context.anchorRequestRef.current = { id: 1 };
  runtime.flush();
  assert.equal(applied, 2);
  assert.equal(runtime.debt.current, 0);
});

/** 各テストで実測キャッシュを分離し、実際の依存を含む高さモデルを読み込む。 */
function loadHeightIndex() {
  return loadProjectModule(
    new URL("../src/components/thread/virtualized/threadVirtualizedHeightIndex.ts", import.meta.url),
  );
}

test("表示前のAA推定が縮むと同じviewportに入る後続セルも準備し、実測済み扱いにはしない", () => {
  const { HeightIndex } = loadHeightIndex();
  const rows = Array.from({ length: 4000 }, (_, index) => `prepared-${index}`);
  const model = new HeightIndex(
    rows,
    (key) => key,
    () => 900,
    (key) => key,
  );
  const prepared = [];
  refineVisibleItemEstimates(model, 0, 712, (index) => {
    prepared.push(index);
    return 180;
  });
  assert.deepEqual(prepared, [0, 1, 2, 3]);
  assert.equal(model.indexAtOffset(711), 3);
  assert.equal(model.isRangeMeasured(0, 3), false);
  assert.equal(model.isRangeLayoutObserved(0, 3), false);
  assert.equal(model.getStableHeight(0), undefined);
  model.update(1, 190);
  prepared.length = 0;
  refineVisibleItemEstimates(model, 30, 712, (index) => {
    prepared.push(index);
    return 180;
  });
  assert.ok(!prepared.includes(0), "途中まで読んでいる先頭セルの高さを変えない");
  assert.ok(!prepared.includes(1), "実測高を推定で上書きしない");
  assert.equal(model.heights[1], 190);
  const total = model.totalHeight;
  assert.equal(model.updateEstimate(2, Number.NaN), 0);
  assert.equal(model.totalHeight, total);
});

test("小数indexの中心移動は、途中に入るAAも座標計算前に準備し、現在の読書位置は変更しない", () => {
  const { HeightIndex } = loadHeightIndex();
  const rows = Array.from({ length: 4000 }, (_, index) => `center-${index}`);
  const model = new HeightIndex(
    rows,
    (key) => key,
    () => 900,
    (key) => key,
  );
  const before = model.offsetForIndex(650);
  let prefixLookups = 0;
  const offsetForIndex = model.offsetForIndex.bind(model);
  model.offsetForIndex = (index) => {
    prefixLookups += 1;
    return offsetForIndex(index);
  };
  const prepared = [];
  prepareVirtualizedScrollTarget(model, 650.5, 712, (index) => {
    prepared.push(index);
    return 180;
  });
  assert.deepEqual(prepared, [650, 651, 649, 648, 647, 646, 652, 653, 654, 655]);
  assert.equal(prefixLookups, 0, "前後の表示範囲は推定更新後の各レス高を加算するだけで求める");
  assert.equal(model.heights[650], 180);
  assert.ok(model.offsetForIndex(650) < before, "上側の可視AAも中心座標の計算前に縮める");
  assert.equal(model.isRangeMeasured(650, 651), false);
  assert.equal(model.getStableHeight(650), undefined);
  const head = model.heights[0];
  prepareVirtualizedScrollTarget(model, Number.NaN, 712, () => 1);
  assert.equal(model.heights[0], head);
});

test("4000件のポップアップは対象周辺だけを推定し、先行行や対象行の実測後も位置を補正する", () => {
  const { HeightIndex } = loadHeightIndex();
  const rows = Array.from({ length: 4000 }, (_, index) => String(index));
  const model = new HeightIndex(
    rows,
    (key) => key,
    120,
    (key) => key,
  );
  const readOffset = (initialScrollIndex, initialScrollAlignment) =>
    loadItemLayoutCallback(
      {
        useCallback: (fn) => fn,
        initialScrollIndex,
        initialScrollAlignment,
        getInitialItemViewPosition,
        initialScrollReferenceIndex: undefined,
        initialScrollOffsetWithinItem: 0,
        initialScrollReferenceViewportOffset: undefined,
        viewportHeightRef: { current: 600 },
      },
      "getInitialLogicalOffset",
    );
  const center = readOffset(2000, "center");
  const tail = readOffset(3999, "end");
  const prepared = [];
  prepareVirtualizedScrollTarget(model, 2000, 600, (index) => {
    prepared.push(index);
    return 200;
  });
  assert.deepEqual(prepared, [2000, 1999, 1998, 1997, 2001, 2002, 2003]);
  const initial = center(model);
  const end = tail(model);
  model.update(1999, 350);
  assert.equal(center(model), initial + 150);
  model.update(2000, 400);
  assert.equal(center(model), initial + 250);
  model.update(2000, 900);
  assert.equal(center(model), model.offsetForIndex(2000), "画面を超える本文は先頭を見せる");
  assert.equal(tail(model), end + 850);
});

test("同じツリー内のフォーカス変更は末尾追従を解除し、実測の1px差だけ補正する", () => {
  const source = ts.createSourceFile("list.tsx", listSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let effect;
  function visit(node) {
    if (
      ts.isCallExpression(node) &&
      node.expression.getText(source) === "useLayoutEffect" &&
      node.arguments[0]?.getText(source).includes("popupFocusRef.current")
    )
      effect = node.arguments[0].getText(source);
    ts.forEachChild(node, visit);
  }
  visit(source);
  assert.ok(effect);
  const commands = [];
  let current = 50;
  let end = true;
  const scope = {
    initialScrollIndex: 74,
    initialScrollAlignment: "center",
    loadedRef: { current: true },
    model: { length: 4000 },
    focusChanged: true,
    popupFocusRef: { current: { index: 3999, alignment: "end", interrupted: true } },
    viewportHeightRef: { current: 600 },
    pendingInitialOffset: 200,
    isContentEndNavigationActive: () => end,
    interruptContentEndNavigation: () => {
      end = false;
    },
    getInitialLogicalOffset: () => 200,
    getLogicalOffset: () => current,
    scrollToLogicalOffset: (value, ...args) => {
      commands.push([value, ...args]);
      current = value;
    },
    Platform: { OS: "android" },
    PixelRatio: { roundToNearestPixel: (x) => Math.round(x * 3) / 3 },
  };
  const correct = vm.runInNewContext(`(${effect})`, scope);
  correct();
  assert.equal(end, false);
  assert.equal(scope.popupFocusRef.current.interrupted, false);
  scope.focusChanged = false;
  scope.pendingInitialOffset = null;
  correct();
  current = 200.1;
  correct();
  assert.deepEqual(commands, [[200, false, true, true]]);
  current = 200 + 1 / 3;
  correct();
  assert.equal(commands.length, 2);
  scope.popupFocusRef.current.interrupted = true;
  current = 35;
  correct();
  assert.equal(commands.length, 2);
});

test("ポップアップの累積高は一律推定・部分実測・更新後とも単純加算と一致する", () => {
  const { HeightIndex, rememberMeasuredHeight } = loadHeightIndex();
  const key = (value) => String(value);
  for (const size of [1, 9, 17, 63, 128, 4000]) {
    const rows = Array.from({ length: size }, (_, i) => i + 1);
    const cacheKey = (value) => `popup-${size}-${value}`;
    for (const cached of [false, true]) {
      const heights = rows.map(() => 120.25);
      if (cached) {
        const middle = Math.floor(size / 2);
        heights[middle] = 310.5;
        rememberMeasuredHeight(cacheKey(middle + 1), 310.5);
      }
      const model = new HeightIndex(rows, cacheKey, 120.25, key);
      for (let round = 0; round < 3; round++) {
        let y = 0;
        for (let i = 0; i < size; i++) {
          assert.equal(model.offsetForIndex(i), y);
          assert.equal(model.indexAtOffset(y), i);
          y += heights[i];
          assert.equal(model.indexAtOffset(y - 0.25), i);
        }
        assert.equal(model.totalHeight, y);
        for (let i = round; i < size; i += 7) {
          heights[i] = 15.5 + (i % 37) * 10;
          model.update(i, heights[i]);
        }
      }
    }
  }
});

test("小数dpの実測差を累積高と再マウント用の高さへ反映する", () => {
  const { HeightIndex } = loadHeightIndex();
  const rows = Array.from({ length: 400 }, (_, index) => String(index));
  const model = new HeightIndex(
    rows,
    (item) => item,
    () => 72,
    (item) => item,
  );
  const nativeHeight = 188 / 2.625;
  for (let index = 0; index < rows.length; index += 1) {
    assert.equal(model.update(index, nativeHeight), nativeHeight - 72);
    assert.equal(model.getStableHeight(index), nativeHeight);
    assert.equal(model.update(index, nativeHeight), 0);
    assert.equal(model.update(index, nativeHeight + 0.001), 0);
    assert.equal(model.getStableHeight(index), nativeHeight);
  }
  assert.ok(Math.abs(model.totalHeight - rows.length * nativeHeight) < 1e-8);
  assert.ok(Math.abs(model.offsetForIndex(399) - 399 * nativeHeight) < 1e-8);
  assert.equal(model.indexAtOffset(399 * nativeHeight + 0.01), 399);
});

test("初回実測は微小差でも推定高を置き換え、実際の1px変化は再計測でも反映する", () => {
  const { HeightIndex } = loadHeightIndex();
  const model = new HeightIndex(
    ["1"],
    (item) => item,
    () => 72,
    (item) => item,
  );
  assert.equal(model.update(0, 71.995), 71.995 - 72);
  assert.equal(model.getStableHeight(0), 71.995);
  const next = 71.995 + 1 / 2.625;
  assert.equal(model.update(0, next), next - 71.995);
  assert.equal(model.totalHeight, next);
});

test("表示アンカーのヘッダー縮小では過去の高さキャッシュを先行適用しない", () => {
  const { HeightIndex, rememberMeasuredHeight } = loadHeightIndex();
  const getKey = (item) => item.key;
  const getItemKey = (item) => item.id;
  const previous = new HeightIndex(
    [
      { id: "1", key: "tall-1" },
      { id: "2", key: "tall-2" },
    ],
    getKey,
    () => 224,
    getItemKey,
  );
  previous.update(0, 224);
  previous.update(1, 224);
  rememberMeasuredHeight("short-1", 200);
  rememberMeasuredHeight("short-2", 200);
  const next = new HeightIndex(
    [
      { id: "1", key: "short-1" },
      { id: "2", key: "short-2" },
    ],
    getKey,
    () => 200,
    getItemKey,
    previous,
    undefined,
    undefined,
    "1",
  );
  assert.equal(next.heights[0], 224);
  assert.equal(next.heights[1], 200);
  assert.equal(next.getStableHeight(0), undefined);
  assert.equal(next.update(0, next.heights[0] - 24), -24);
  assert.equal(next.totalHeight, 400);
});

/** AAコンポーネントを実行し、親幅の初回適用・再マウント・幅変更を検証する。 */
function createAsciiArtRenderer(platform = "web", density = 1) {
  let state;
  const jsx = (type, props) => ({ type, props });
  const react = {
    useCallback: (fn) => fn,
    useMemo: (fn) => fn(),
    useState: (initial) => {
      state ??= typeof initial === "function" ? initial() : initial;
      return [
        state,
        (next) => {
          state = typeof next === "function" ? next(state) : next;
        },
      ];
    },
  };
  const exports = {};
  const modules = {
    react,
    "react/jsx-runtime": { jsx, jsxs: jsx },
    "react-native": {
      Platform: { OS: platform, select: (values) => values.default },
      PixelRatio: { get: () => density },
      StyleSheet: { create: (styles) => styles },
      View: "View",
    },
    "../../functions/thread/asciiArtLayout": { getAsciiArtLayout },
    "../../functions/thread/responseBodyLayoutWidth": { getResponseBodyLayoutWidth },
    "./ConfiguredLongPressText": { ConfiguredLongPressText: "Text" },
  };
  const { outputText } = ts.transpileModule(aaSource, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  vm.runInNewContext(outputText, {
    exports,
    require: (name) => {
      assert.ok(modules[name], name);
      return modules[name];
    },
  });
  return exports.AsciiArtText;
}

test("AAは初回・再マウントとも親の本文幅で描画し、画面幅変更も即時反映する", () => {
  const body = Array(12).fill("（＿）".repeat(10)).join("\n");
  for (let mount = 0; mount < 3; mount += 1) {
    const render = createAsciiArtRenderer();
    for (const contentWidth of [342, 240.5, 500]) {
      const tree = render({ body, enabled: true, contentWidth });
      const textStyle = tree.props.children.props.style.at(-1);
      assert.equal(textStyle.fontSize, getAsciiArtLayout(body, contentWidth).fontSize);
      assert.equal(textStyle.lineHeight, getAsciiArtLayout(body, contentWidth).lineHeight);
    }
  }
});

test("親幅を持たないポップアップのAAは実測幅を利用できる", () => {
  const body = "（＿）".repeat(20);
  const render = createAsciiArtRenderer();
  const initial = render({ body, enabled: true });
  initial.props.onLayout({ nativeEvent: { layout: { width: 280 } } });
  const measured = render({ body, enabled: true });
  assert.equal(measured.props.children.props.style.at(-1).fontSize, getAsciiArtLayout(body, 280).fontSize);
});

test("AA・未判定の通常文も共有のpixel幅補正を使い、AAの親幅の再測定を妨げない", () => {
  const body = "  ┌────┐\n  │ ／＼ │\n  └────┘";
  const render = createAsciiArtRenderer("android", 2.625);
  let tree = render({ body, enabled: true });
  assert.equal(tree.props.style.width, "100%", "親幅変更を検知するコンテナは固定幅にしない");
  tree.props.onLayout({ nativeEvent: { layout: { width: 436 / 2.625 } } });
  tree = render({ body, enabled: true });
  let textStyle = Object.assign({}, ...tree.props.children.props.style.filter(Boolean));
  assert.equal(Math.ceil(Math.fround(Math.fround(textStyle.width) * 2.625)), 436);
  tree.props.onLayout({ nativeEvent: { layout: { width: 704 / 2.625 } } });
  tree = render({ body, enabled: true });
  textStyle = Object.assign({}, ...tree.props.children.props.style.filter(Boolean));
  assert.equal(Math.ceil(Math.fround(Math.fround(textStyle.width) * 2.625)), 704);
  const ordinary = render({ body: "本文😀", contentWidth: 436 / 2.625, enabled: undefined });
  const ordinaryStyle = Object.assign({}, ...ordinary.props.style.filter(Boolean));
  assert.equal(Math.ceil(Math.fround(Math.fround(ordinaryStyle.width) * 2.625)), 436);
});

test("AAの設定文字サイズは初回・変更・ポップアップで上限として使い、狭い幅だけ縮小する", () => {
  const body = "  ┌────┐\n  │ ／＼ │\n  └────┘";
  const render = createAsciiArtRenderer();
  for (const preferredFontSize of [24, 10, 15]) {
    const tree = render({ body, contentWidth: 300, preferredFontSize });
    assert.equal(tree.props.children.props.style.at(-1).fontSize, preferredFontSize);
  }
  const narrow = render({ body, contentWidth: 70, preferredFontSize: 24 });
  assert.equal(narrow.props.children.props.style.at(-1).fontSize, getAsciiArtLayout(body, 70, 24).fontSize);
  const popup = createAsciiArtRenderer();
  popup({ body, preferredFontSize: 24 }).props.onLayout({ nativeEvent: { layout: { width: 300 } } });
  assert.equal(popup({ body, preferredFontSize: 24 }).props.children.props.style.at(-1).fontSize, 24);
});

test("長いURL付きAAは初回・幅変更・ポップアップでAA本体に合わせ、リンク要素を保持する", () => {
  const art = "  ┌────────────┐\n  │ ／＼ ／＼ ／＼ │\n  └────────────┘";
  const url = `https://example.com/${"abc/".repeat(500)}`;
  const body = `${art}\n${url}`;
  const children = { type: "link", props: { url } };
  const render = createAsciiArtRenderer();
  for (const contentWidth of [300, 150, 500]) {
    const tree = render({ body, contentWidth, children });
    assert.deepEqual({ ...tree.props.children.props.style.at(-1) }, getAsciiArtLayout(art, contentWidth));
    assert.equal(tree.props.children.props.children, children);
  }
  const popup = createAsciiArtRenderer();
  popup({ body, children }).props.onLayout({ nativeEvent: { layout: { width: 300 } } });
  const tree = popup({ body, children });
  assert.deepEqual({ ...tree.props.children.props.style.at(-1) }, getAsciiArtLayout(art, 300));
  assert.equal(tree.props.children.props.children, children);
});

test("自作の幾何学AA全種が本番のAA自動判定を通り、初回から実幅で表示される", () => {
  for (const bodyPattern of ["aa", "wide-aa", "tall-aa", "mixed-aa"]) {
    const content = createResponseLayoutTestContent(
      { ...DEFAULT_RESPONSE_LAYOUT_TEST_OPTIONS, header: "donguri", body: bodyPattern },
      bodyPattern,
    );
    const body = content.datText.split("<>")[3].replaceAll("<br>", "\n");
    const tree = createAsciiArtRenderer()({ body, contentWidth: 342 });
    assert.equal(tree.props.children.props.style.at(-1).fontSize, getAsciiArtLayout(body, 342).fontSize);
  }
});

/** 実際のセル配置式を使い、nativeのピクセル丸めによる寸法の変化を再現する。 */
function loadNativeCellTop() {
  const source = ts.createSourceFile("cell.tsx", cellSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let expression;
  const visit = (node) => {
    if (
      ts.isVariableDeclaration(node) &&
      node.name.getText(source) === "containerTop" &&
      node.initializer?.getText(source).includes("correctionDebt")
    )
      expression = node.initializer.getText(source);
    ts.forEachChild(node, visit);
  };
  const container = source.statements.find(
    (node) => ts.isFunctionDeclaration(node) && node.name?.text === "LegacyStabilizedItemContainer",
  );
  assert.ok(container);
  visit(container);
  assert.ok(expression);
  return (top, correctionDebt, density) =>
    vm.runInNewContext(expression, {
      top,
      correctionDebt,
      PixelRatio: { roundToNearestPixel: (value) => Math.round(value * density) / density },
      Platform: { OS: "android" },
    });
}

test("ジャンプと位置補正で配置先が変わっても同じセルの実測ピクセル高を変動させない", () => {
  const nativeTop = loadNativeCellTop();
  for (const density of [1, 1.5, 2.625, 3]) {
    const heights = new Set();
    for (let i = 0; i < 50; i++) {
      const top = nativeTop(489_000 + i * 0.071, i * 0.037, density);
      const intrinsicHeight = 188.4 / density;
      heights.add(Math.round((top + intrinsicHeight) * density) - Math.round(top * density));
    }
    assert.deepEqual([...heights], [188], `density=${density}`);
    // 本当にヘッダーが1行増えた差は丸め誤差として捨てない。
    const top = nativeTop(489_000.3, 12.7, density);
    assert.equal(Math.round((top + 241.4 / density) * density) - Math.round(top * density), 241);
  }
});

test("RedMagicの長い一覧でもYogaのfloat座標によって同じ高さが1px往復しない", () => {
  const nativeTop = loadNativeCellTop();
  const density = 3.25;
  const heights = new Set();
  for (let i = 0; i < 200; i++) {
    const top = Math.fround(nativeTop(230_000 + i * 0.071, i * 0.037, density));
    // Yogaは絶対座標で丸めた上下端をfloatに戻してから外寸を算出する。
    const round = (value) => Math.fround(Math.round(value * density) / density);
    const height = Math.fround(round(top + Math.fround(1374.49 / density)) - round(top));
    heights.add(Math.round(height * density));
  }
  assert.deepEqual([...heights], [1374]);
});

test("Androidの同一ピクセル高のセル再測定では保存高・補正を往復させない", () => {
  const density = 2.625;
  const runtime = createHeaderCorrectionRuntime(600_000);
  const remembered = [];
  let commits = 0;
  runtime.model.heights[1] = 485 / density;
  const onLayout = loadItemLayoutCallback({
    ...runtime.context,
    Platform: { OS: "android" },
    PixelRatio: { roundToNearestPixel: (height) => Math.round(height * density) / density },
    rememberMeasuredHeight: (_key, height) => remembered.push(height),
    scheduleMeasuredLayoutCommit: () => {
      commits += 1;
    },
  });
  for (let i = 0; i < 100; i++) {
    onLayout("1", "1", { nativeEvent: { layout: { height: i % 2 ? 184.75 : 184.8125 } } });
  }
  assert.equal(commits, 0);
  assert.equal(runtime.debt.current, 0);
  assert.deepEqual(remembered, [], "同じ実測高でキャッシュを書き直さない");
  // 実際に1ピクセル増えた場合は再測定として採用する。
  onLayout("1", "1", { nativeEvent: { layout: { height: 486 / density } } });
  assert.equal(commits, 1);
  assert.equal(runtime.model.heights[1], 486 / density);
});

test("Androidのヘッダー小数誤差は再描画せず、実際の1行増加は本文位置へ反映する", () => {
  const density = 2.625;
  const header = { current: null };
  const body = { current: { body: "本文", responseNumber: 1, width: 300, layout: { y: 50, height: 160 } } };
  let commits = 0;
  const onLayout = loadHeaderTextLayout({
    Platform: { OS: "android" },
    PixelRatio: { roundToNearestPixel: (height) => Math.round(height * density) / density },
    headerTextLayoutRef: header,
    headerLayoutKey: "header",
    committedHeaderMeasurementKeyRef: { current: "header" },
    previousBodyLayoutRef: body,
    displayBody: "本文",
    item: { index: 1 },
    responseBodyWidth: 300,
    setHeaderLayoutRevision: () => {
      commits += 1;
    },
    onBodyLayout: (_index, _next, _previous, applyLayout) => applyLayout(),
  });
  for (let i = 0; i < 100; i++) onLayout({ nativeEvent: { layout: { height: i % 2 ? 40.375 : 40.4375 } } });
  assert.equal(commits, 0, "初回の自然高だけで全セルを再描画しない");
  assert.equal(header.current.height, 106 / density);
  onLayout({ nativeEvent: { layout: { height: 60.5625 } } });
  assert.equal(commits, 1);
  assert.equal(header.current.height, 159 / density);
  assert.ok(Math.abs(body.current.layout.y - (50 + 53 / density)) < 1e-9);
});

for (const delta of [-24, 24]) {
  test(`既読線の上にある複数ヘッダーを同じcommitで補正する（差分=${delta}）`, () => {
    const runtime = createHeaderCorrectionRuntime(50);
    runtime.context.getVisibleReadBoundary = () => ({ index: 2, includeItem: false });
    runtime.context.pendingBoundaryLayoutsRef = { current: new Map() };
    const content = loadItemLayoutCallback(runtime.context, "preserveVisibleItemContentPosition");
    runtime.context.scheduleMeasuredLayoutCommitRef.current = loadItemLayoutCallback(
      runtime.context,
      "scheduleMeasuredLayoutCommit",
    );
    let applied = 0;
    const before = runtime.model.offsetForIndex(2);
    const apply = () => {
      applied++;
      return true;
    };
    content("0", 30, 30 + delta, 70, apply);
    content("1", 40, 40 + delta, 160, apply);
    assert.equal(applied, 0);
    assert.equal(runtime.model.offsetForIndex(2), before);
    runtime.flush();
    assert.equal(applied, 2);
    assert.equal(runtime.model.offsetForIndex(2) - runtime.debt.current, before);
    assert.equal(runtime.debt.current, delta * 2);
    content("2", 30, 30 + delta, 70, apply);
    assert.equal(applied, 3, "線より下のヘッダーは補正しない");
  });
}

test("画面下端で一部だけ見えている既読線は、直前のセルが伸びても同じ位置に残る", () => {
  const runtime = createHeaderCorrectionRuntime(142);
  const marker = { itemKey: "2", edge: "start", height: 36 };
  runtime.context.getVisibleReadBoundary = loadItemLayoutCallback(
    {
      ...runtime.context,
      readBoundaryAnchorRef: { current: marker },
      viewportHeightRef: { current: 180 },
      resolveVisibleReadBoundary,
    },
    "getVisibleReadBoundary",
  );
  const item = loadItemLayoutCallback(runtime.context);
  const before = runtime.model.offsetForIndex(2) - runtime.context.getLogicalOffset();
  item("1", "1", { nativeEvent: { layout: { height: 224 } } });
  item("2", "2", { nativeEvent: { layout: { height: 136 } } });
  assert.equal(runtime.debt.current, 24);
  assert.equal(runtime.model.offsetForIndex(2) - runtime.context.getLogicalOffset(), before);
});

for (const includeItem of [false, true]) {
  test(`既読線基準の外寸実測は線の下を補正しない（セル末尾=${includeItem}）`, () => {
    const runtime = createHeaderCorrectionRuntime(50);
    runtime.context.getVisibleReadBoundary = () => ({ index: 1, includeItem });
    const item = loadItemLayoutCallback(runtime.context);
    item("0", "0", { nativeEvent: { layout: { height: 124 } } });
    assert.equal(runtime.debt.current, 24);
    item("1", "1", { nativeEvent: { layout: { height: 224 } } });
    assert.equal(runtime.debt.current, includeItem ? 48 : 24);
    item("2", "2", { nativeEvent: { layout: { height: 124 } } });
    assert.equal(runtime.debt.current, includeItem ? 48 : 24);
  });
}

test("スクロール通知では待機中のRAFを取り消して同じイベント内で範囲更新する", () => {
  let updates = 0;
  let sequence = 0;
  const frames = new Map();
  const schedule = loadItemLayoutCallback(
    {
      useCallback: (fn) => fn,
      rangeFrameRef: { current: null },
      updateVisibleRange: () => {
        updates++;
      },
      requestAnimationFrame: (fn) => {
        frames.set(++sequence, fn);
        return sequence;
      },
      cancelAnimationFrame: (id) => frames.delete(id),
      performance: { now: () => 0 },
      traceThreadLayout: () => {},
      isThreadLayoutTraceEnabled: () => false,
    },
    "scheduleVisibleRangeUpdate",
  );
  schedule();
  schedule();
  assert.equal(frames.size, 1, "レイアウト由来の更新は1フレームにまとめる");
  assert.equal(updates, 0);
  schedule(true);
  assert.equal(updates, 1, "スクロール由来の更新は次のRAFを待たない");
  assert.equal(frames.size, 0, "古いRAFから二重更新しない");
  schedule();
  assert.equal(frames.size, 1, "次の通常更新は再びまとめられる");
  for (const fn of frames.values()) fn();
  assert.equal(updates, 2);
});

test("つまみの通知待ちにUI側が進んだ場合、移動直前の最新位置を使い最終確定座標は保持する", async () => {
  const source = await readFile(
    new URL("../src/components/thread/ThreadActivityScrollbar.tsx", import.meta.url),
    "utf8",
  );
  const dispatched = [];
  const active = { get: () => true };
  const pending = { current: 10 };
  const last = { current: null };
  const dispatch = loadItemLayoutCallback(
    {
      useCallback: (fn) => fn,
      scrollDispatchTimerRef: { current: 1 },
      pendingScrollIndexRef: pending,
      nativeScrollRequestGenerationRef: { current: null },
      ownedThumbSampleRef: { current: null },
      acknowledgeNativeThumbPosition() {},
      lastDispatchedScrollIndexRef: last,
      lastScrollDispatchAtRef: { current: 0 },
      performance: { now: () => 1 },
      scrollCallbacksRef: { current: { onScrollToIndex: (index) => dispatched.push(index) } },
      traceThreadLayout: () => {},
      isThreadLayoutTraceEnabled: () => false,
      nativeDragActive: active,
      nativeThumbTopSample: null,
      thumbTop: { get: () => 600 },
      trackHeightRef: { current: 1024 },
      thumbHeightRef: { current: 24 },
      metricsRef: { current: { totalCount: 1001 } },
      clamp: (value, min, max) => Math.min(max, Math.max(min, value)),
    },
    "dispatchPendingScrollIndex",
    source,
  );
  dispatch();
  assert.deepEqual(dispatched, [600], "過去の10番ではなく現在のつまみ位置へ移動する");
  pending.current = 20;
  dispatch();
  assert.deepEqual(dispatched, [600], "遅れて届いた通知で同じ位置を二重描画しない");
  active.get = () => false;
  pending.current = 750;
  dispatch();
  assert.deepEqual(dispatched, [600, 750], "ドラッグ終了後は確定要求をそのまま反映する");
});

test("ネイティブつまみは認識開始時にtranslationがリセットされても全移動量と戻り位置を保つ", async () => {
  const source = await readFile(
    new URL("../src/components/thread/ThreadActivityScrollbar.tsx", import.meta.url),
    "utf8",
  );
  const shared = (initial) => {
    let value = initial;
    return {
      get: () => value,
      set: (next) => {
        value = next;
      },
    };
  };
  const callbacks = {};
  const builder = {};
  for (const name of [
    "enabled",
    "maxPointers",
    "activeOffsetY",
    "failOffsetX",
    "shouldCancelWhenOutside",
    "onBegin",
    "onStart",
    "onUpdate",
    "onFinalize",
  ]) {
    builder[name] = (value) => {
      callbacks[name] = value;
      return builder;
    };
  }
  const thumbTop = shared(40);
  let sampledTop;
  let pendingFrame;
  const finished = [];
  const createPan = () => builder;
  const context = {
    useCallback: (fn) => fn,
    useMemo: (fn) => fn(),
    Gesture: { Pan: createPan },
    Platform: { OS: "android" },
    thumbPositionResolved: true,
    NATIVE_THUMB_DRAG_ACTIVATION_DISTANCE: 6,
    NATIVE_HORIZONTAL_GESTURE_CANCEL_DISTANCE: 10,
    cancelAnimation: () => {},
    nativeDragActive: shared(false),
    nativeDragGeneration: shared(0),
    nativeSampledThumbTop: shared(0),
    nativeThumbFrame: shared(null),
    pendingNativeThumbTop: shared(0),
    nativeThumbTopSample: { setBlocking: (top) => (sampledTop = top) },
    COALESCE_NATIVE_THUMB_COMMANDS: true,
    nativeDragStartThumbTop: shared(0),
    nativeDragStartPageY: shared(0),
    maximumThumbTravel: shared(1000),
    thumbTop,
    runOnJS: (fn) => fn,
    beginNativeThumbDrag: () => {},
    commitNativeThumbTop: () => {},
    requestAnimationFrame: (callback) => {
      pendingFrame = callback;
      return 0;
    },
    cancelAnimationFrame: () => {
      pendingFrame = undefined;
    },
    finishNativeThumbDrag: (top) => finished.push(top),
    getThreadScrollbarDragDistance,
  };
  context.resolveNativeThumbTop = loadItemLayoutCallback(context, "resolveNativeThumbTop", source);
  context.cancelNativeThumbFrame = loadItemLayoutCallback(context, "cancelNativeThumbFrame", source);
  context.publishNativeThumbFrame = loadItemLayoutCallback(context, "publishNativeThumbFrame", source);
  loadItemLayoutCallback(context, "nativeThumbGesture", source);
  callbacks.onBegin({ absoluteY: 100 });
  callbacks.onStart();
  assert.equal(sampledTop, 40);
  callbacks.onUpdate({ absoluteY: 180, translationY: 0 });
  pendingFrame();
  assert.equal(thumbTop.get(), 120, "認識成立までの80pxも反映する");
  assert.equal(sampledTop, 120);
  callbacks.onUpdate({ absoluteY: 100, translationY: -80 });
  pendingFrame();
  assert.equal(thumbTop.get(), 40, "元の指位置に戻ればつまみも元へ戻る");
  callbacks.onUpdate({ absoluteY: 180, translationY: 0 });
  callbacks.onFinalize({ absoluteY: 100 });
  assert.deepEqual(finished, [40], "最後のMOVEが古くても指を離した位置を確定する");
  assert.equal(thumbTop.get(), 40);
  assert.equal(sampledTop, null, "離指後はリスト配信待ちの移動座標を破棄する");
});

test("AndroidのつまみViewから始まる操作は親Responderが奪わず、拡張範囲とWebは既存経路を使う", async () => {
  const source = await readFile(
    new URL("../src/components/thread/ThreadActivityScrollbar.tsx", import.meta.url),
    "utf8",
  );
  const nativeTouchRef = { current: { startedOnThumb: true, startedOnNativeThumb: true } };
  const context = {
    useCallback: (fn) => fn,
    thumbPositionResolved: true,
    nativeTouchRef,
    isThumbTouch: () => true,
    trackTapEnabled: true,
    Platform: { OS: "android" },
    cancelStationaryJump: () => {},
    stationaryTouchSlop: 8,
    isHorizontalNavigationGesture: () => false,
    isVerticalScrollbarDrag: () => true,
    NATIVE_THUMB_DRAG_ACTIVATION_DISTANCE: 6,
    NATIVE_VERTICAL_DRAG_SLOP_MARGIN: 2,
  };
  const shouldStart = loadItemLayoutCallback(context, "shouldStartPanResponder", source);
  const event = { nativeEvent: { locationY: 100 } };
  const movement = { dx: 0, dy: 50 };
  assert.equal(shouldStart(event, movement), false, "UI側のPanを親JS側から中断しない");
  nativeTouchRef.current.startedOnNativeThumb = false;
  assert.equal(shouldStart(event, movement), true, "View外の拡張タッチ範囲はドラッグできる");
  nativeTouchRef.current.startedOnNativeThumb = true;
  context.Platform.OS = "web";
  assert.equal(shouldStart(event, movement), true, "Webは従来のResponderを使う");
  context.Platform.OS = "ios";
  assert.equal(shouldStart(event, movement), true, "未計測のiOS経路は維持する");
});

test("つまみジャンプ後に本文フリックを開始したら初回2レス制限を解除する", () => {
  const priority = { current: true };
  const popupFocusRef = { current: { interrupted: false } };
  const active = { current: false };
  const begin = loadItemLayoutCallback(
    {
      useCallback: (fn) => fn,
      prioritizeJumpMountRef: priority,
      popupFocusRef,
      nativeAutoScroll: { finish() {} },
      modeSwitchPendingRef: { current: false },
      scrollActiveRef: active,
      scrollMotionRef: { current: { offset: 0, time: 0, velocity: 0 } },
      continuousProgrammaticScrollRef: { current: false },
      traceThreadLayout: () => {},
      correctionDebtRef: { current: 0 },
      physicalOffsetRef: { current: 1200 },
      interruptContentEndNavigation: () => {},
      cancelEndpointJumpRender: () => {},
      suspendAnchorOnUserScroll: () => {},
      contentStartJumpPendingRef: { current: false },
    },
    "beginUserScroll",
  );
  begin();
  assert.equal(popupFocusRef.current.interrupted, true);
  assert.equal(priority.current, false);
  assert.equal(active.current, true);
});

test("つまみの連続移動中は終端通知が挟まっても速度予測を維持する", () => {
  const motion = { current: { offset: 1200, time: 80, velocity: 2.5 } };
  const finish = loadItemLayoutCallback(
    {
      useCallback: (fn) => fn,
      traceThreadLayout: () => {},
      correctionDebtRef: { current: 0 },
      physicalOffsetRef: { current: 1200 },
      correctionDebtVisualRef: { current: 0 },
      scrollActiveRef: { current: true },
      scrollMotionRef: motion,
      continuousProgrammaticScrollRef: { current: true },
      scheduleVisibleRangeUpdate: () => {},
      reconcileCorrectionDebt: () => {},
    },
    "finishUserScroll",
  );
  finish();
  assert.deepEqual(motion.current, { offset: 1200, time: 80, velocity: 2.5 });
});

test("通常スクロールの終端では古い速度予測を次の操作へ持ち越さない", () => {
  const motion = { current: { offset: 1200, time: 80, velocity: 2.5 } };
  let preparationRevision = 0;
  const finish = loadItemLayoutCallback(
    {
      useCallback: (fn) => fn,
      traceThreadLayout: () => {},
      correctionDebtRef: { current: 0 },
      physicalOffsetRef: { current: 1240 },
      correctionDebtVisualRef: { current: 0 },
      scrollActiveRef: { current: true },
      scrollMotionRef: motion,
      continuousProgrammaticScrollRef: { current: false },
      FAST_BODY_PREPARATION_VELOCITY: 2,
      setPreparationRevision: (update) => {
        preparationRevision = update(preparationRevision);
      },
      scheduleVisibleRangeUpdate: () => {},
      reconcileCorrectionDebt: () => {},
    },
    "finishUserScroll",
  );
  finish();
  assert.equal(motion.current.offset, 1240);
  assert.equal(motion.current.time, 0);
  assert.equal(motion.current.velocity, 0);
  assert.equal(preparationRevision, 1, "停止後に画面外の本文準備を再開する");
});

test("分割AAは親が用意した寸法を使い、自身の全文計算を省く", () => {
  const render = createAsciiArtRenderer();
  const body = Array(20).fill("（＿）".repeat(30)).join("\n");
  const preparedLayout = { fontSize: 11, lineHeight: 14 };
  const tree = render({ body, enabled: true, contentWidth: 342, preparedLayout });
  assert.equal(tree.props.children.props.style.at(-1).fontSize, preparedLayout.fontSize);
  assert.equal(tree.props.children.props.style.at(-1).lineHeight, preparedLayout.lineHeight);
});

test("表示設定を繰り返し変えても現行モデルにある本文の準備通知だけを保持する", () => {
  const { HeightIndex } = loadHeightIndex();
  let ready = new Set(["shared"]);
  for (let i = 0; i < 10; i++) {
    const rows = Array.from({ length: 2000 }, (_, index) => `${i}-${index}`);
    const model = new HeightIndex(
      [...rows, "shared", "waiting"],
      (key) => key,
      () => 100,
      (key) => key,
    );
    for (const key of rows) ready.add(key);
    ready = model.retainReadyKeys(ready);
    assert.equal(ready.size, 2001);
    assert.ok(ready.has("shared") && ready.has(rows[0]) && !ready.has("waiting"));
  }
});

test("ツリーと投稿者一覧は初期配置を軽く保ち、フリック中は通常レスと同じ反転範囲を描く", () => {
  const { getResponseScrollMountRange } = loadProjectModule(
    new URL("../src/functions/thread/prioritizedMountRange.ts", import.meta.url),
  );
  const context = {
    model: { indexAtOffset: (offset) => Math.floor(offset / 80) },
    transitionOffset: 1600,
    viewportHeight: 640,
    requiredRenderRange: { start: 20, end: 27 },
    targetRenderRange: { start: 0, end: 60 },
    getResponseScrollMountRange,
    getPopupMountRange,
  };
  const range = (initialScrollAlignment, normalScrollPreparation) => ({
    ...loadItemLayoutCallback({ ...context, initialScrollAlignment, normalScrollPreparation }, "bodyScrollMountRange"),
  });
  assert.deepEqual(range(undefined, true), { start: 12, end: 35 });
  for (const alignment of ["center", "end", "start"]) {
    assert.deepEqual(range(alignment, false), { start: 16, end: 32 });
    assert.deepEqual(range(alignment, true), range(undefined, true));
  }
});

test("最新の自分のレスは初期位置が決まってから、末尾到達の確認中にも先読みする", () => {
  const context = {
    preparePopupTree: true,
    initialPositionTransitionsReady: true,
    Platform: { OS: "android" },
    loadedRef: { current: true },
    isModelTransition: false,
    anchorRequest: null,
    endpointJumpRender: null,
    requestedContentEndOffset: 3000,
    canPrepareForBodyScroll: false,
  };
  const prepare = (overrides) => loadItemLayoutCallback({ ...context, ...overrides }, "prepareTreeRows");
  assert.equal(prepare({}), true);
  assert.equal(prepare({ initialPositionTransitionsReady: false }), false);
  assert.equal(prepare({ isModelTransition: true }), false);
  assert.equal(prepare({ preparePopupTree: false }), false);
  assert.equal(prepare({ Platform: { OS: "web" } }), false);
});

test("ポップアップの初回・再表示・安価での移動は実文字の配置確認で止めず、手動スクロール後だけ検査する", () => {
  const context = {
    preparePopupTree: true,
    canCheckMountedCells: true,
    initialScrollAlignment: "end",
    initialTargetIndex: 99,
    focusChanged: false,
    popupFocus: { interrupted: false },
  };
  const check = (overrides) => {
    const scope = { ...context, ...overrides };
    scope.followingPopup = loadItemLayoutCallback(scope, "followingPopup");
    return loadItemLayoutCallback(scope, "checkMountedPopupViewport");
  };
  assert.equal(check({}), false);
  const dragged = { popupFocus: { interrupted: true } };
  assert.equal(check(dragged), true);
  assert.equal(check({ ...dragged, focusChanged: true, initialScrollAlignment: "center" }), false);
  assert.equal(check({ ...dragged, canCheckMountedCells: false }), false);
  assert.equal(check({ ...dragged, preparePopupTree: false }), false);
  assert.equal(check({}), false);
});

test("同じワッチョイ4,000件の再表示は移動先の全行が現在の幅で配置されるまで待つ", () => {
  const keys = new Set(["旧幅3997", "新幅3998", "新幅3999"]);
  const model = {
    indexAtOffset: (y) => Math.floor(y / 100),
    getCacheKey: (index) => `新幅${index}`,
    isRangeLayoutObserved: (start, end) => start === 3997 && end === 3999,
  };
  const layoutCommitFrameRef = { current: 123 };
  const laidOutCoverageRef = { current: { getLaidOutRange: () => null } };
  const read = loadItemLayoutCallback(
    {
      initialScrollAlignment: "start",
      scrollRef: {},
      onPositionTimeout: () => {},
      usePopupInitialPosition: (_ref, enabled, readPosition) => enabled && readPosition,
      model,
      modelRef: { current: model },
      viewportRevisionRef: { current: 1 },
      viewportHeightRef: { current: 300 },
      layoutCommitFrameRef,
      correctionDebt: 10,
      correctionDebtRef: { current: 10 },
      getInitialLogicalOffset: () => 399700,
      getLogicalContentHeight: () => 400000,
      getThreadLayoutAuditModelId: () => 2,
      laidOutCoverageRef,
      contentReadyCacheKeysRef: { current: keys },
    },
    "popupReady",
  );
  assert.equal(read(), null);
  layoutCommitFrameRef.current = null;
  assert.equal(read(), null);
  laidOutCoverageRef.current.getLaidOutRange = (range, id) => (id === 2 ? range : null);
  assert.equal(read(), null);
  keys.add("新幅3997");
  assert.deepEqual({ ...read() }, { offset: 399690, contentHeight: 399990, viewportHeight: 300 });
});

test("Androidの中央寄せは4,000件の前方の累積誤差や実測前後で1px反転しない", () => {
  const density = 2.625;
  const readOffset = loadItemLayoutCallback(
    {
      Platform: { OS: "android" },
      PixelRatio: { get: () => density },
      useCallback: (fn) => fn,
      initialScrollIndex: 2001,
      initialScrollAlignment: "center",
      getInitialItemViewPosition,
      initialScrollReferenceIndex: undefined,
      initialScrollOffsetWithinItem: 0,
      initialScrollReferenceViewportOffset: undefined,
      viewportHeightRef: { current: Math.fround(1791 / density) },
    },
    "getInitialLogicalOffset",
  );
  for (const start of [401200.00001, 399999.99999, 390012.4, 390012.6]) {
    const offset = readOffset({
      length: 4000,
      totalHeight: 360000,
      heights: { 2001: 760 / density },
      offsetForIndex: () => start / density,
    });
    assert.equal(Math.round(start) - Math.round(offset * density), 516);
  }
});

test("Androidの初回ポップアップだけ同一バッチの行高を次のフレーム前にまとめて反映する", () => {
  const { context, flush } = createHeaderCorrectionRuntime(80);
  const tasks = [];
  let revisions = 0;
  const notified = { current: false };
  const commit = loadItemLayoutCallback(
    {
      ...context,
      Platform: { OS: "android" },
      initialPositionTransitionsReadyRef: { current: false },
      initialScrollAlignment: "end",
      initialLoadNotifiedRef: notified,
      queueMicrotask: (fn) => tasks.push(fn),
      forceLayoutRevision: () => revisions++,
    },
    "scheduleMeasuredLayoutCommit",
  );
  commit(10);
  commit(8);
  assert.equal(tasks.length, 1);
  tasks.shift()();
  assert.equal(revisions, 1);
  notified.current = true;
  commit(4);
  assert.equal(tasks.length, 0);
  flush();
  assert.equal(revisions, 2);
});

test("長文を末尾から開く時だけ、可視行の伸縮を再スクロールなしで吸収する", () => {
  for (const [alignment, loaded, dragging, correction] of [
    ["end", false, false, 24],
    ["end", true, false, 0],
    ["end", false, true, 0],
    ["center", false, false, 0],
  ]) {
    const { context, debt } = createHeaderCorrectionRuntime(300);
    const measure = loadItemLayoutCallback({
      ...context,
      Platform: { OS: "android" },
      PixelRatio: { roundToNearestPixel: (height) => height },
      initialScrollAlignment: alignment,
      initialLoadNotifiedRef: { current: loaded },
      scrollActiveRef: { current: dragging },
      viewportHeightRef: { current: 100 },
    });
    measure("2", "2", { nativeEvent: { layout: { height: 124 } } });
    assert.equal(debt.current, correction);
  }
});
