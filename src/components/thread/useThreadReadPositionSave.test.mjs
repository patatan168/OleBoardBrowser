/** 移動中の既読候補と、リスト破棄前の最終位置保存を実行検証する。 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import { resolveLastVisibleResponseBodyNumber } from "../../functions/thread/responseBodyVisibility.ts";
import { resolveResponseRelativeReadOffset } from "../../functions/thread/threadReadPosition.ts";

const text = readFileSync(new URL("./useThreadScreenCore.ts", import.meta.url), "utf8");
const source = ts.createSourceFile("core.ts", text, ts.ScriptTarget.Latest, true);
const saveModule = new URL("./useThreadReadPositionSave.ts", import.meta.url);
const refNames = new Set(`${text} ${readFileSync(saveModule, "utf8")}`.match(/\b\w+Ref\b/g));

/** 本番の保存処理と終了effectを、移動・ref切断・effect終了の順に動かす。 */
function fixture(ephemeral = false) {
  const names = new Set(["handleVisibleRangeChanged", "cleanupThreadRuntime"]);
  const declarations = [];
  let registration;
  const visit = (node) => {
    if (ts.isVariableDeclaration(node) && names.has(node.name.getText(source))) {
      declarations.push(`const ${node.name.getText(source)} = ${node.initializer.getText(source)};`);
    }
    if (ts.isCallExpression(node) && /^use(?:Layout)?Effect$/.test(node.expression.getText(source))) {
      if (node.arguments[0]?.getText(source) === "() => () => cleanupThreadRuntime()")
        registration = node.getText(source);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  assert.equal(declarations.length, names.size);
  assert.ok(registration);
  const refs = Object.fromEntries([...refNames].map((name) => [name, { current: null }]));
  const saved = [];
  const timers = new Map();
  const idleCallbacks = new Map();
  let now = 1;
  const layoutCleanups = [];
  const passiveCleanups = [];
  const items = Array.from({ length: 10 }, (_, index) => ({ index: index + 1 }));
  const snapshot = { status: "idle", geometryRevision: 1, modelRevision: 1, requestId: null, targetRevision: 1 };
  let offset = 100;
  const list = {
    getScrollAnchor: () => ({ index: Math.floor(offset / 100), offsetWithinItem: offset % 100, offset }),
    getLayout: (index) => ({ y: index * 100, height: 100 }),
    getScrollbarMetrics: () => ({
      scrollOffset: offset,
      viewportHeight: 250,
      firstVisibleIndex: Math.floor(offset / 100),
      lastVisibleIndex: Math.floor((offset + 250) / 100),
    }),
    getContentEndNavigationSnapshot: () => snapshot,
    isContentEndNavigationPending: () => snapshot.status === "seeking",
  };
  const initial = {
    urlRef: "thread",
    listRef: list,
    parsedDatRef: items,
    displayedDatRef: items,
    responseBodyLayoutsRef: {
      url: "thread",
      layouts: new Map(items.map((item) => [item.index, { y: 20, height: 70 }])),
    },
    firstVisibleListIndexRef: 1,
    lastVisibleListIndexRef: 3,
    scrollOffsetRef: 100,
    listContentHeightRef: 1000,
    listViewportHeightRef: 250,
    viewportWidthRef: 360,
    restoreCompletedRef: true,
    listScrollActiveRef: true,
    postedResponseEndSessionRef: { locked: false },
    rawSearchActiveRef: false,
    renderedSearchActiveRef: false,
    searchRestorePendingRef: false,
  };
  for (const [name, value] of Object.entries(initial)) refs[name].current = value;
  const hooks = {
    useCallback: (callback) => callback,
    useRef: (current) => ({ current }),
  };
  const clearTimer = (ref) => {
    timers.delete(ref.current);
    ref.current = null;
  };
  const { useThreadReadPositionSave: createReadPositionOperations } = loadTypeScriptModule(
    saveModule,
    {
      react: hooks,
      "@/functions/thread/postedResponseEndSession": {
        isPostedResponseEndSessionLocked: (session) => session.locked,
      },
      "@/functions/thread/responseBodyVisibility": { resolveLastVisibleResponseBodyNumber },
      "@/functions/thread/threadReadPosition": {
        resolveResponseRelativeReadOffset,
        saveThreadReadPosition: async (url, position) => saved.push({ url, position }),
      },
      "./threadScreenTiming": {
        clearTimer,
        READ_POSITION_SAVE_DELAY: 300,
        READ_POSITION_END_TOLERANCE: 1,
        READ_POSITION_IDLE_TIMEOUT: 750,
      },
    },
    {
      Date: { now: () => now },
      setTimeout(callback, delay) {
        const id = Symbol();
        timers.set(id, { callback, delay });
        return id;
      },
      requestIdleCallback(callback) {
        const id = Symbol();
        idleCallbacks.set(id, callback);
        return id;
      },
      cancelIdleCallback: (id) => idleCallbacks.delete(id),
    },
  );
  const operations = createReadPositionOperations({ ephemeral, ...refs });
  const context = {
    ...refs,
    ...hooks,
    ...operations,
    useEffectEvent: (callback) => callback,
    useLayoutEffect: (effect) => layoutCleanups.push(effect()),
    useEffect: (effect) => passiveCleanups.push(effect()),
    clearTimer,
    cancelAnimationFrame() {},
    cancelPostedResponseGestureProtection() {},
    pullUpFooterRecovery: { cancel() {} },
    cancelSearchRestoreCompletionTimer() {},
    cancelSearchRestoreKeyboardTimer() {},
    updateActivityScrollbarMetrics() {},
  };
  const { outputText } = ts.transpileModule(
    `${declarations.join("\n")}\n${registration};\n({handleVisibleRangeChanged});`,
    { compilerOptions: { target: ts.ScriptTarget.ES2022 } },
  );
  const callbacks = vm.runInNewContext(outputText, context);
  return {
    refs,
    saved,
    timers,
    snapshot,
    idleCallbacks,
    operations,
    advanceTimers(milliseconds) {
      now += milliseconds;
      for (const [id, { callback, delay }] of [...timers]) {
        assert.ok(milliseconds >= delay);
        timers.delete(id);
        callback();
      }
    },
    runIdleCallbacks() {
      for (const [id, callback] of idleCallbacks) {
        idleCallbacks.delete(id);
        callback();
      }
    },
    move(nextOffset) {
      offset = nextOffset;
    },
    notify(visibleItems = items) {
      const metrics = list.getScrollbarMetrics();
      callbacks.handleVisibleRangeChanged(metrics.firstVisibleIndex, metrics.lastVisibleIndex, visibleItems);
    },
    unmount() {
      for (const cleanup of layoutCleanups) cleanup();
      refs.listRef.current = null;
      for (const cleanup of passiveCleanups) cleanup();
    },
  };
}

test("スクロール中も最新の既読候補を記録し、ストレージ書き込みは予約しない", () => {
  const f = fixture();
  f.move(300);
  f.notify();
  assert.equal(f.refs.pendingReadPositionRef.current?.position.responseNumber, 5);
  assert.equal(f.saved.length, 0);
  assert.equal(f.timers.size, 0);
});

test("連番スレッドの既読境界は表示範囲と次レスだけで求める", () => {
  const f = fixture();
  const items = Array.from({ length: 4000 }, (_, index) => ({ index: index + 1 }));
  let reads = 0;
  f.refs.displayedDatRef.current = new Proxy(items, {
    get(target, key) {
      if (key !== "length") reads++;
      return Reflect.get(target, key);
    },
  });
  f.move(300);
  f.notify();
  assert.equal(f.refs.pendingReadPositionRef.current.position.readBoundaryViewportOffset, 200);
  assert.ok(reads <= 5);
});

test("ツリーで次レスが前後しても、欠番があっても既読より大きい最小番号を選ぶ", () => {
  for (const [tail, expected] of [
    [[9, 6, 7], 300],
    [[9, 8, 7], 400],
    [[], null],
  ]) {
    const f = fixture();
    f.refs.displayedDatRef.current = [1, 2, 3, 4, 5, ...tail].map((index) => ({ index }));
    f.move(300);
    f.notify();
    assert.equal(f.refs.pendingReadPositionRef.current.position.readBoundaryViewportOffset, expected);
  }
});

test("慣性中に戻ると、ref切断前の最新位置と既読境界を保存する", () => {
  const f = fixture();
  f.notify();
  // 同じ可視項目内の移動も、離脱時には古いonScrollのrefや可視通知に依存せず捕捉する。
  f.move(350);
  f.unmount();
  assert.equal(f.saved.length, 1);
  assert.equal(f.saved[0].position.responseNumber, 6);
  assert.equal(f.saved[0].position.firstVisibleResponseNumber, 4);
  assert.equal(f.saved[0].position.offsetWithinResponse, 50);
  assert.equal(f.saved[0].position.scrollOffset, 350);
  assert.equal("viewMode" in f.saved[0].position, false);
  assert.equal(f.timers.size, 0);
});

for (const [name, value] of [
  ["restoreCompletedRef", false],
  ["rawSearchActiveRef", true],
  ["renderedSearchActiveRef", true],
  ["searchReturnPositionRef", {}],
  ["searchRestorePendingRef", true],
  ["initialEndRestoreRuntimeRef", {}],
  ["genericContentEndRuntimeRef", {}],
  ["postedResponseEndSessionRef", { locked: true }],
]) {
  test(`離脱時も未確定位置や検索結果を通常の既読へ保存しない: ${name}`, () => {
    const f = fixture();
    f.refs[name].current = value;
    f.unmount();
    assert.equal(f.saved.length, 0);
  });
}

test("末尾要求が未確定の間に離脱しても暫定末尾を保存しない", () => {
  const f = fixture();
  f.snapshot.status = "seeking";
  f.unmount();
  assert.equal(f.saved.length, 0);
});

test("練習画面は閲覧位置を保存せず、元の履歴に影響しない", () => {
  const f = fixture(true);
  f.move(350);
  f.notify();
  f.unmount();
  assert.equal(f.saved.length, 0);
});

test("静止後の候補はアイドル時に一度だけ保存し、末尾の要求世代が変わったら破棄する", () => {
  const f = fixture();
  f.refs.listScrollActiveRef.current = false;
  f.notify();
  f.advanceTimers(300);
  assert.equal(f.saved.length, 0);
  assert.equal(f.idleCallbacks.size, 1);
  f.runIdleCallbacks();
  assert.equal(f.saved.length, 1);

  f.snapshot.status = "settled";
  f.move(500);
  f.notify();
  f.advanceTimers(300);
  f.refs.listRef.current.getContentEndNavigationSnapshot = () => ({ ...f.snapshot, targetRevision: 2 });
  f.runIdleCallbacks();
  assert.equal(f.saved.length, 1);
});

test("末尾移動を始めると予約中のアイドル保存と候補を両方破棄する", () => {
  const f = fixture();
  f.refs.listScrollActiveRef.current = false;
  f.notify();
  f.advanceTimers(300);
  f.operations.discardReadPositionSave();
  assert.equal(f.refs.pendingReadPositionRef.current, null);
  assert.equal(f.idleCallbacks.size, 0);
  assert.equal(f.saved.length, 0);
});

test("ツリー順で途中に最大レス番号があっても既読候補と表示位置を混同しない", () => {
  const f = fixture();
  f.notify([{ index: 1 }, { index: 7 }, { index: 12 }, { index: 3 }]);
  assert.equal(f.refs.firstVisibleResponseRef.current, 3);
  assert.equal(f.refs.lastVisibleResponseRef.current, 12);
  assert.equal(f.refs.firstVisibleListIndexRef.current, 1);
  assert.equal(f.refs.lastVisibleListIndexRef.current, 3);
});
