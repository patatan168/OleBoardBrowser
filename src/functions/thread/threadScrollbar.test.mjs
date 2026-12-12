import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { shouldRevealInitialScrollbar } from "./initialScrollbarVisibility.ts";
import {
  getThreadScrollbarCurrentIndex,
  getThreadScrollbarDragDistance,
  getThreadScrollbarThumbHeight,
  getThreadScrollbarThumbProgress,
  getThreadScrollbarViewportCenterIndex,
  snapThreadScrollbarThumbTop,
} from "./threadScrollbar.ts";

/** 本番の実測完了処理を実行し、DAT取得との完了順序を検証する。 */
function createMeasuredStartCallback(initialCacheAbsent, loadResolved, contentReady = true) {
  const source = ts.createSourceFile(
    "controller.ts",
    readFileSync(new URL("../../components/thread/useThreadScrollController.ts", import.meta.url), "utf8"),
    ts.ScriptTarget.Latest,
    true,
  );
  let initializer;
  const visit = (node) => {
    if (ts.isVariableDeclaration(node) && node.name.getText(source) === "handleItemLayoutMeasured") {
      initializer = node.initializer.getText(source);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  assert.ok(initializer);
  const state = { ready: false, overlayReleased: false };
  const restoreCompletedRef = { current: false };
  const context = {
    useCallback: (callback) => callback,
    initialCacheAbsent,
    initialThreadLoadResolvedRef: { current: loadResolved },
    initialEndRestoreRuntimeRef: { current: null },
    initialEndRestoreTimerRef: { current: null },
    currentInitialListPosition: {
      url: "thread",
      sourceReadPosition: null,
      targetResponseNumber: 1,
      viewPosition: 0,
      offsetWithinResponse: 0,
      readBoundaryResponseNumber: null,
      readBoundaryViewportOffset: null,
    },
    urlRef: { current: "thread" },
    listRef: {
      current: {
        isContentReady: () => contentReady,
        isLayoutMeasured: () => true,
        getScrollAnchor: () => ({ offset: 0 }),
        recomputeViewableItems: () => {},
      },
    },
    parsedDatRef: { current: [{}] },
    displayedDatRef: { current: [{}] },
    viewportWidthRef: { current: 400 },
    scrollOffsetRef: { current: 0 },
    restoreCompletedRef,
    resolveCurrentInitialListPosition: (position) => position,
    resolveThreadReadRestoreIndex: () => 0,
    releaseInitialRenderOverlay: () => {
      state.overlayReleased = true;
    },
    setInitialScrollbarPositionReady: (ready) => {
      state.ready = ready;
    },
    shouldRevealInitialScrollbar,
  };
  const { outputText } = ts.transpileModule(`const callback = ${initializer}; callback;`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  });
  return { callback: vm.runInNewContext(outputText, context), state, restoreCompletedRef };
}

test("対象レスの外寸だけが実測済みでも本文完成前は初回表示を解禁しない", () => {
  const { callback, state, restoreCompletedRef } = createMeasuredStartCallback(false, true, false);
  callback(0);
  assert.equal(restoreCompletedRef.current, false);
  assert.equal(state.overlayReleased, false);
});

test("復元済みのレスを再測定しても初回表示処理を繰り返さない", () => {
  const { callback, state, restoreCompletedRef } = createMeasuredStartCallback(false, true);
  callback(0);
  assert.equal(restoreCompletedRef.current, true);
  state.overlayReleased = false;
  callback(0);
  assert.equal(state.overlayReleased, false);
});

for (const [cached, loaded, expected] of [
  [false, true, true],
  [false, false, false],
  [true, false, true],
]) {
  test(`先頭レス実測で位置復元を終えたときのつまみ表示（キャッシュ=${cached}・DAT完了=${loaded}）`, () => {
    const { callback, state, restoreCompletedRef } = createMeasuredStartCallback(!cached, loaded);
    callback(1);
    assert.equal(restoreCompletedRef.current, false, "対象外レスの実測では復元しない");
    callback(0);
    assert.equal(restoreCompletedRef.current, true);
    assert.equal(state.overlayReleased, true);
    assert.equal(state.ready, expected);
  });
}

test("キャッシュ済みスレッドは位置復元完了時につまみを表示する", () => {
  assert.equal(
    shouldRevealInitialScrollbar({
      initialCacheAbsent: false,
      initialThreadLoadResolved: false,
      restoreCompleted: true,
    }),
    true,
  );
});

test("未キャッシュスレッドはDAT取得と位置復元の両方が完了するまでつまみを隠す", () => {
  assert.equal(
    shouldRevealInitialScrollbar({
      initialCacheAbsent: true,
      initialThreadLoadResolved: false,
      restoreCompleted: true,
    }),
    false,
  );
  assert.equal(
    shouldRevealInitialScrollbar({
      initialCacheAbsent: true,
      initialThreadLoadResolved: true,
      restoreCompleted: false,
    }),
    false,
  );
  assert.equal(
    shouldRevealInitialScrollbar({
      initialCacheAbsent: true,
      initialThreadLoadResolved: true,
      restoreCompleted: true,
    }),
    true,
  );
});

test("ネイティブのドラッグはResponder取得時にリセットされたdyを混ぜない", () => {
  assert.equal(
    getThreadScrollbarDragDistance({
      currentPageY: 600,
      responderDistance: -6,
      startPageY: 1_400,
      useResponderDistance: false,
    }),
    -800,
  );
  assert.equal(
    getThreadScrollbarDragDistance({
      currentPageY: 1_300,
      responderDistance: -100,
      startPageY: 1_400,
      useResponderDistance: false,
    }),
    -100,
  );
});

test("WebのドラッグはPanResponderのdyを使う", () => {
  assert.equal(
    getThreadScrollbarDragDistance({
      currentPageY: 600,
      responderDistance: -250,
      startPageY: 1_400,
      useResponderDistance: true,
    }),
    -250,
  );
});

test("端から2px以内だけ先頭・末尾へ吸着する", () => {
  assert.equal(snapThreadScrollbarThumbTop(2, 100), 0);
  assert.equal(snapThreadScrollbarThumbTop(2.1, 100), 2.1);
  assert.equal(snapThreadScrollbarThumbTop(97.9, 100), 97.9);
  assert.equal(snapThreadScrollbarThumbTop(98, 100), 100);
});

test("移動範囲が狭い場合は吸着範囲を3分の1までに抑える", () => {
  assert.equal(snapThreadScrollbarThumbTop(1, 3), 0);
  assert.equal(snapThreadScrollbarThumbTop(1.1, 3), 1.1);
  assert.equal(snapThreadScrollbarThumbTop(1.9, 3), 1.9);
  assert.equal(snapThreadScrollbarThumbTop(2, 3), 3);
});

test("本文が表示領域より短い場合はトラック全体をつまみにする", () => {
  assert.equal(getThreadScrollbarThumbHeight(320, 600, 480), 480);
});

test("本文が表示領域より長い場合はピクセル比率でつまみ高を固定する", () => {
  assert.equal(getThreadScrollbarThumbHeight(1_200, 600, 480), 240);
});

test("非常に長い本文でも操作可能な最小高を守る", () => {
  assert.equal(getThreadScrollbarThumbHeight(100_000, 600, 480), 24);
});

test("先頭と末尾のレスが同時に見える短い一覧でも、実位置から両端を区別する", () => {
  const metrics = {
    contentHeight: 650,
    firstVisibleIndex: 0,
    lastVisibleIndex: 9,
    totalCount: 10,
    viewportHeight: 600,
  };
  assert.equal(getThreadScrollbarCurrentIndex({ ...metrics, scrollOffset: 0 }), 0);
  assert.equal(getThreadScrollbarCurrentIndex({ ...metrics, scrollOffset: 50 }), 9);
});

test("本文全体が表示領域に収まる場合はつまみ位置を動かさない", () => {
  assert.equal(
    getThreadScrollbarCurrentIndex({
      contentHeight: 320,
      firstVisibleIndex: 0,
      lastVisibleIndex: 9,
      scrollOffset: 0,
      totalCount: 10,
      viewportHeight: 600,
    }),
    0,
  );
});

test("1レスの長文は実スクロール量に合わせてつまみを末尾まで動かす", () => {
  const metrics = {
    contentHeight: 1_200,
    firstVisibleIndex: 0,
    lastVisibleIndex: 0,
    totalCount: 1,
    viewportHeight: 600,
  };
  assert.equal(getThreadScrollbarThumbProgress({ ...metrics, scrollOffset: 0 }), 0);
  assert.equal(getThreadScrollbarThumbProgress({ ...metrics, scrollOffset: 300 }), 0.5);
  assert.equal(getThreadScrollbarThumbProgress({ ...metrics, scrollOffset: 600 }), 1);
});

test("高さが不均一でも表示領域中央の実測位置を小数indexへ戻す", () => {
  const layouts = Array.from({ length: 11 }, (_, index) =>
    index < 10 ? { height: 20, y: index * 20 } : { height: 400, y: 200 },
  );
  const centerIndex = getThreadScrollbarViewportCenterIndex(
    {
      scrollOffset: 0,
      totalCount: layouts.length,
      viewportHeight: 600,
    },
    (offset) => layouts.findIndex((layout) => offset < layout.y + layout.height),
    (index) => layouts[index],
  );

  assert.ok(centerIndex !== null);
  assert.ok(Math.abs(centerIndex - (9 + 110 / 210)) < 0.000_001);
  assert.equal(
    getThreadScrollbarCurrentIndex({
      centerVisibleIndex: centerIndex,
      contentHeight: 1_200,
      firstVisibleIndex: 0,
      lastVisibleIndex: 10,
      scrollOffset: 100,
      totalCount: layouts.length,
      viewportHeight: 600,
    }),
    centerIndex,
  );
});

test("高速移動で可視通知が古くても実offsetだけから中央indexを求める", () => {
  const layouts = Array.from({ length: 100 }, (_, index) => ({ height: 100, y: index * 100 }));
  const centerIndex = getThreadScrollbarViewportCenterIndex(
    {
      scrollOffset: 7_200,
      totalCount: layouts.length,
      viewportHeight: 600,
    },
    (offset) => Math.min(layouts.length - 1, Math.floor(offset / 100)),
    (index) => layouts[index],
  );

  assert.equal(centerIndex, 74.5);
});

/** 本番の通知処理を実行し、親に残った旧座標が混ざらないことを検証する。 */
test("再レイアウト・ジャンプ後は一覧の同一時点のmetricsだけを通知する", () => {
  const source = ts.createSourceFile(
    "core.ts",
    readFileSync(new URL("../../components/thread/useThreadScreenCore.ts", import.meta.url), "utf8"),
    ts.ScriptTarget.Latest,
    true,
  );
  const initializers = new Map();
  const visit = (node) => {
    if (ts.isVariableDeclaration(node) && node.initializer)
      initializers.set(node.name.getText(source), node.initializer.getText(source));
    ts.forEachChild(node, visit);
  };
  visit(source);
  const snapshot = {
    contentHeight: 10000,
    scrollOffset: 3200,
    viewportHeight: 600,
    totalCount: 100,
    centerVisibleIndex: 34.5,
    firstVisibleIndex: 32,
    lastVisibleIndex: 37,
  };
  let received;
  let reads = 0;
  const context = {
    useCallback: (callback) => callback,
    listRef: {
      current: {
        getScrollbarMetrics: () => {
          reads += 1;
          return snapshot;
        },
        getIndexAtOffset: () => 99,
        getLayout: () => ({ y: 9900, height: 100 }),
      },
    },
    listViewportHeightRef: { current: 600 },
    scrollbarContentHeightRef: { current: 8000 },
    firstVisibleListIndexRef: { current: 99 },
    lastVisibleListIndexRef: { current: 99 },
    scrollOffsetRef: { current: 9900 },
    displayedDatRef: { current: Array(100) },
    getThreadScrollbarViewportCenterIndex,
    activityScrollbarRef: {
      current: {
        updateResponseMetrics: (metrics) => {
          received = metrics;
        },
      },
    },
  };
  const { outputText } = ts.transpileModule(
    `const readActivityScrollbarMetrics = ${initializers.get("readActivityScrollbarMetrics")};
     const callback = ${initializers.get("updateActivityScrollbarMetrics")}; callback();`,
    { compilerOptions: { target: ts.ScriptTarget.ES2022 } },
  );
  vm.runInNewContext(outputText, context);
  assert.equal(reads, 0);
  assert.equal(received(), snapshot);
  assert.equal(reads, 1);
});

test("つまみのスナップショットは論理補正と同じモデルの本文高を使い、更新フッターを含めない", () => {
  const source = ts.createSourceFile(
    "list.tsx",
    readFileSync(new URL("../../components/thread/ThreadVirtualizedList.tsx", import.meta.url), "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  let method;
  const visit = (node) => {
    if (ts.isMethodDeclaration(node) && node.name.getText(source) === "getScrollbarMetrics")
      method = node.getText(source);
    ts.forEachChild(node, visit);
  };
  visit(source);
  assert.ok(method);
  const model = {
    length: 100,
    totalHeight: 11000,
    heights: Array(100).fill(110),
    indexAtOffset: (y) => Math.min(99, Math.floor(y / 110)),
    offsetForIndex: (index) => index * 110,
  };
  const context = {
    modelRef: { current: model },
    viewportHeightRef: { current: 660 },
    getLogicalOffset: () => 3300,
    CONTENT_BOTTOM_PADDING: 12,
    getThreadScrollbarViewportCenterIndex,
  };
  const { outputText } = ts.transpileModule(`({${method}}).getScrollbarMetrics();`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  });
  const metrics = vm.runInNewContext(outputText, context);
  assert.equal(metrics.scrollOffset, 3300);
  assert.equal(metrics.contentHeight, 11012);
  assert.equal(metrics.centerVisibleIndex, 32.5);
  assert.equal(metrics.firstVisibleIndex, 30);
});

for (const totalCount of [10, 289, 455]) {
  test(`末尾判定の1dp境界をまたぐ微小な寸法変化でつまみが跳ねない（${totalCount}レス）`, () => {
    const metrics = {
      contentHeight: 50000,
      viewportHeight: 667,
      totalCount,
      centerVisibleIndex: totalCount - 3,
      firstVisibleIndex: totalCount - 6,
      lastVisibleIndex: totalCount - 1,
    };
    const maximumOffset = metrics.contentHeight - metrics.viewportHeight;
    const tops = [1.1, 0.9, 1.2, 0.8, 0].map(
      (remaining) => getThreadScrollbarThumbProgress({ ...metrics, scrollOffset: maximumOffset - remaining }) * 643,
    );
    assert.ok(Math.max(...tops) - Math.min(...tops) < 0.6, JSON.stringify(tops));
    assert.equal(tops.at(-1), 643);
  });
}

test("両端への追従は短いスレッドでも連続し、先頭・中間・末尾へ単調に進む", () => {
  const metrics = {
    contentHeight: 650,
    viewportHeight: 600,
    totalCount: 10,
    centerVisibleIndex: 4.5,
    firstVisibleIndex: 0,
    lastVisibleIndex: 9,
  };
  const progress = Array.from({ length: 501 }, (_, i) =>
    getThreadScrollbarThumbProgress({ ...metrics, scrollOffset: i / 10 }),
  );
  assert.equal(progress[0], 0);
  assert.equal(progress[250], 0.5);
  assert.equal(progress[500], 1);
  for (let i = 1; i < progress.length; i++) {
    assert.ok(progress[i] >= progress[i - 1]);
    assert.ok(progress[i] - progress[i - 1] < 0.01);
  }
});
