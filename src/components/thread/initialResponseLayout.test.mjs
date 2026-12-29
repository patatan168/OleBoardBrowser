/** ヘッダー実測・本文・初回復元の完了順序と、初回の既読線補正を実行検証する。 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { componentFixture } from "../../../scripts/helpers/componentFixture.mjs";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import {
  resolveInitialReadLogicalOffset,
  resolveThreadReadRestoreIndex,
  resolveThreadReadRestoreTarget,
} from "../../functions/thread/threadReadPosition.ts";
import { resolveVisibleReadBoundary } from "./visibleReadBoundary.ts";

/** 実際のcallbackをASTから読み込み、レイアウト通知とRAFを任意の順序で実行する。 */
function callback(file, name, globals) {
  const source = ts.createSourceFile(
    file,
    readFileSync(new URL(file, import.meta.url), "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  let initializer;
  function visit(node) {
    if (ts.isVariableDeclaration(node) && node.name.getText(source) === name)
      initializer = node.initializer.getText(source);
    ts.forEachChild(node, visit);
  }
  visit(source);
  assert.ok(initializer, name);
  return vm.runInNewContext(
    ts.transpileModule(`(${initializer})`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText,
    { useCallback: (run) => run, ...globals },
  );
}

test("初回レスと幅が揃ったレンダーから、表示先をリストへ渡す", () => {
  const items = [{ index: 1 }, { index: 4 }, { index: 5 }];
  const options = {
    useMemo: (run) => run(),
    initialListPosition: null,
    initialResponseNumber: undefined,
    initialScopeReady: true,
    parsedDat: items,
    displayedDat: items,
    storedReadPosition: { url: "fixture", position: null },
    url: "fixture",
    viewportWidth: 400,
    resolveThreadReadRestoreIndex,
    resolveThreadReadRestoreTarget,
  };
  const resolve = (override) =>
    callback("./useThreadScrollController.ts", "pendingInitialListPosition", { ...options, ...override });

  assert.equal(resolve({}).targetResponseNumber, 1);
  assert.equal(resolve({ initialResponseNumber: 3 }).targetResponseNumber, 4);
  assert.equal(resolve({ initialScopeReady: false }), null);
  assert.equal(resolve({ storedReadPosition: null }), null);
  assert.equal(resolve({ viewportWidth: 0 }), null);
  assert.equal(resolve({ initialListPosition: { url: "fixture" } }), null);
});

test("初回の閲覧位置読み込みでは空の画面を再初期化せず、別URLへ切り替えるときだけ破棄する", () => {
  const initialThreadScopeUrlRef = { current: null };
  let clears = 0;
  const reset = callback("./useThreadScreenCore.ts", "resetThreadScope", {
    useEffectEvent: (run) => run,
    initialThreadScopeUrlRef,
    clearPreviousThreadScope: () => {
      clears += 1;
    },
    ephemeral: true,
    refreshGenerationRef: { current: 0 },
    refreshingRef: { current: false },
  });

  reset("fixture")();
  assert.equal(clears, 0);
  initialThreadScopeUrlRef.current = "fixture";
  reset("other-fixture")();
  assert.equal(clears, 1);
});

/** Reactのcommitと本文完了effectを個別に進める最小hook実行環境。 */
function contentFixture() {
  const slots = [];
  let cursor = 0;
  let effects = [];
  const hooks = {
    useMemo(create, deps) {
      const index = cursor++;
      const previous = slots[index];
      if (!previous || deps.some((value, i) => value !== previous.deps[i])) slots[index] = { deps, value: create() };
      return slots[index].value;
    },
    useCallback(run, deps) {
      return hooks.useMemo(() => run, deps);
    },
    useLayoutEffect(run, deps) {
      hooks.useMemo(() => {
        effects.push(run);
      }, deps);
    },
  };
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(readFileSync(new URL("./useResponseContentReady.ts", import.meta.url), "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS },
    }).outputText,
    { exports, require: () => hooks },
  );
  const notified = [];
  const onReady = () => notified.push(true);
  const defaultBody = {};
  const runHook = exports.useResponseContentReady;
  let headerReady;
  return {
    notified,
    render(height, body = defaultBody, key = "header", hidden = false) {
      cursor = 0;
      const readiness = runHook(key, height, body, hidden, onReady);
      headerReady = readiness.onHeaderReady;
      return readiness.onBodyReady;
    },
    headerReady: () => headerReady(),
    commit() {
      const pending = effects;
      effects = [];
      for (const run of pending) run();
    },
  };
}

test("本文が先に準備されても、ヘッダーの固定高commitまでは完了を通知しない", () => {
  const f = contentFixture();
  f.render(undefined)();
  f.commit();
  assert.equal(f.notified.length, 0);
  f.render(48);
  assert.equal(f.notified.length, 0);
  f.commit();
  assert.equal(f.notified.length, 1);
  f.render(48)();
  f.commit();
  assert.equal(f.notified.length, 1);
});

test("初回ヘッダーの自然高は実際のlayout通知で確定し、固定高への再描画を要求しない", () => {
  const f = contentFixture();
  f.render(undefined)();
  f.commit();
  assert.equal(f.notified.length, 0);
  f.headerReady();
  assert.equal(f.notified.length, 1);
});

test("ヘッダーが先に確定した場合は本文の準備を待つ", () => {
  const f = contentFixture();
  const bodyReady = f.render(48);
  f.commit();
  assert.equal(f.notified.length, 0);
  bodyReady();
  assert.equal(f.notified.length, 1);
});

test("本文・幅の変更は旧レスの準備状態を引き継がず、NGレスは実測を要求しない", () => {
  const f = contentFixture();
  f.render(48)();
  f.commit();
  f.render(undefined, {}, "new-width");
  f.commit();
  assert.equal(f.notified.length, 1);
  f.render(undefined, {}, "ng", true);
  f.commit();
  assert.equal(f.notified.length, 2);
});

/** テスト用の1引数ホストから、実際の初回表示フックを呼ぶ。 */
function InitialLoadHost({ useThreadInitialLoad, ready, handler }) {
  return useThreadInitialLoad(ready, handler);
}

/** フックを実行し、入力のcommitとRAFを別々に進める。 */
function listFixture({ androidAtomicPlacement = true, platform = "android" } = {}) {
  const fixture = componentFixture();
  const layout = { revision: 0, observed: false, correctionPending: false };
  const frames = new Map();
  let frameId = 0;
  let notifications = 0;
  let now = 0;
  const { useThreadInitialLoad } = loadTypeScriptModule(
    new URL("./useThreadInitialLoad.ts", import.meta.url),
    {
      react: { ...fixture.react, useLayoutEffect: fixture.react.useEffect },
      "react-native": { Platform: { OS: platform } },
      "./NativeThreadScrollPlaceholder": { supportsNativeScrollCorrection: androidAtomicPlacement },
      "./StabilizedItemContainer": { REMOUNT_LAYOUT_STABILIZATION_MS: 120 },
    },
    {
      requestAnimationFrame: (run) => {
        frames.set(++frameId, run);
        return frameId;
      },
      cancelAnimationFrame: (id) => frames.delete(id),
    },
  );
  const onLoad = () => notifications++;
  const commit = (ready = true, handler = onLoad) =>
    fixture.render(InitialLoadHost, { useThreadInitialLoad, ready, handler });
  const load = commit();
  load.setRequiredRange({ start: 0, end: 1 }, (index) => ["a", "b"][index]);
  return {
    layout,
    load,
    commit,
    schedule() {
      load.begin(() => layout);
    },
    get notifications() {
      return notifications;
    },
    get pendingFrames() {
      return frames.size;
    },
    unmount() {
      fixture.render(() => null);
    },
    frame() {
      now += 8.33;
      const pending = [...frames.values()];
      frames.clear();
      for (const run of pending) run(now);
    },
  };
}

test("可視レス全件の準備と実測を待ち、Fabricでは固定120ms待機を追加しない", () => {
  const f = listFixture();
  f.schedule();
  f.load.contentReadyCacheKeysRef.current.add("a");
  f.layout.observed = true;
  f.frame();
  f.frame();
  assert.equal(f.notifications, 0);
  f.load.contentReadyCacheKeysRef.current.add("b");
  f.frame();
  f.frame();
  assert.equal(f.notifications, 1);
  assert.equal(f.load.transitionsReadyRef.current, false);
  f.frame();
  assert.equal(f.load.transitionsReadyRef.current, false);
  f.frame();
  assert.equal(f.commit().transitionsReady, true);
});

test("全文を待つ初回表示では、データ確定後にレイアウトの静止を確認する", () => {
  const f = listFixture();
  f.commit(false);
  f.load.contentReadyCacheKeysRef.current = new Set(["a", "b"]);
  f.layout.observed = true;
  f.schedule();
  for (let i = 0; i < 5; i++) f.frame();
  assert.equal(f.notifications, 0);
  f.commit();
  f.layout.revision++;
  f.frame();
  f.frame();
  assert.equal(f.notifications, 0);
  f.frame();
  assert.equal(f.notifications, 1);
});

test("本文準備だけでは解除せず、実測後の補正commitと高さ変更の静止を待つ", () => {
  const f = listFixture();
  f.schedule();
  f.load.contentReadyCacheKeysRef.current = new Set(["a", "b"]);
  f.frame();
  f.frame();
  assert.equal(f.notifications, 0);
  f.layout.observed = true;
  f.layout.correctionPending = true;
  f.frame();
  f.frame();
  assert.equal(f.notifications, 0);
  f.layout.correctionPending = false;
  f.frame();
  f.layout.revision++;
  f.frame();
  assert.equal(f.notifications, 0);
  f.frame();
  f.frame();
  assert.equal(f.notifications, 1);
});

test("初回描画の確定は最新の通知先へ一度だけ届き、破棄時に残りのフレームを取り消す", () => {
  const f = listFixture();
  f.schedule();
  f.schedule();
  assert.equal(f.pendingFrames, 1);
  let updated = 0;
  f.commit(true, () => updated++);
  f.load.contentReadyCacheKeysRef.current = new Set(["a", "b"]);
  f.layout.observed = true;
  f.frame();
  f.frame();
  assert.equal(f.notifications, 0);
  assert.equal(updated, 1);
  assert.equal(f.pendingFrames, 1);
  f.unmount();
  assert.equal(f.pendingFrames, 0);
});

test("旧Androidのセル高さ保持が終了するまでは、レイアウトが静止しても通知しない", () => {
  const f = listFixture({ androidAtomicPlacement: false });
  f.layout.observed = true;
  f.load.contentReadyCacheKeysRef.current = new Set(["a", "b"]);
  f.schedule();
  for (let i = 0; i < 16; i++) f.frame();
  assert.equal(f.notifications, 0);
  f.frame();
  assert.equal(f.notifications, 1);
});

test("保存位置復元が先に終わっても、リストの安定通知前はマスクを解除しない", () => {
  const ready = { current: false },
    hidden = [];
  const release = callback("./useThreadScrollController.ts", "releaseInitialRenderOverlay", {
    initialListLoadCompletedRef: ready,
    Platform: { OS: "android" },
    initialRenderOverlayRef: { current: { setNativeProps: () => hidden.push(true) } },
    traceThreadLayout() {},
    setInitialRenderReady() {},
  });
  release();
  assert.equal(hidden.length, 0);
  ready.current = true;
  release();
  assert.equal(hidden.length, 1);
});

test("初回マスク中も、画面内の既読線をヘッダー高さ変更の基準にする", () => {
  const resolve = callback("./ThreadVirtualizedList.tsx", "getVisibleReadBoundary", {
    loadedRef: { current: true },
    initialLoadNotifiedRef: { current: false },
    anchorRequestRef: { current: null },
    isContentEndNavigationActive: () => false,
    getLogicalOffset: () => 80,
    viewportHeightRef: { current: 300 },
    readBoundaryAnchorRef: { current: { itemKey: "1", edge: "end", height: 36 } },
    modelRef: { current: { heights: [100, 200], indexForItemKey: Number, offsetForIndex: (i) => i * 100 } },
    resolveVisibleReadBoundary,
  });
  assert.equal(resolve().offset, 264);
});

/** 初期セル実測とonLoadを分け、保存位置が推定モデルへ固定されないことを検証する。 */
function readRestoreFixture(position) {
  const text = readFileSync(new URL("./useThreadScrollController.ts", import.meta.url), "utf8");
  const refs = Object.fromEntries([...new Set(text.match(/\b\w+Ref\b/g))].map((name) => [name, { current: null }]));
  const frames = [];
  const items = Array.from({ length: 30 }, (_, i) => ({ index: i + 1 }));
  let offset = 760 - position.readBoundaryViewportOffset;
  let referenceY = 760;
  let releases = 0;
  const list = {
    getScrollAnchor: () => ({ offset }),
    getLayout: (index) => ({ y: index === 0 ? 0 : referenceY }),
    isLayoutMeasured: () => true,
    isContentReady: () => true,
    recomputeViewableItems() {},
    interruptContentEndRequest() {},
    scrollToOffset: (value) => {
      offset = value.offset;
    },
  };
  Object.assign(refs.listRef, { current: list });
  refs.urlRef.current = "thread";
  refs.parsedDatRef.current = items;
  refs.displayedDatRef.current = items;
  refs.viewportWidthRef.current = 371;
  refs.restoreCompletedRef.current = false;
  refs.initialEndRestoreSequenceRef.current = 0;
  const context = {
    ...refs,
    initialCacheAbsent: false,
    Platform: { OS: "android" },
    PixelRatio: { get: () => 2.625 },
    currentInitialListPosition: position,
    resolveCurrentInitialListPosition: (value) => value,
    resolveThreadReadRestoreIndex,
    resolveInitialReadLogicalOffset,
    shouldRevealInitialScrollbar: () => true,
    setInitialScrollbarPositionReady() {},
    traceThreadLayout() {},
    clearTimer: (ref) => {
      ref.current = null;
    },
    releaseInitialRenderOverlay: () => {
      releases++;
    },
    requestAnimationFrame: (run) => frames.push(run),
  };
  const measured = callback("./useThreadScrollController.ts", "handleItemLayoutMeasured", context);
  const apply = callback("./useThreadScrollController.ts", "applyInitialListPosition", {
    ...context,
    handleItemLayoutMeasured: measured,
    handleContentEndNavigationSnapshotChange() {},
  });
  const load = callback("./useThreadScrollController.ts", "handleInitialListLoad", {
    ...context,
    applyInitialListPosition: apply,
  });
  return {
    refs,
    measured,
    load,
    measureRange(y) {
      referenceY = y;
    },
    frame() {
      for (const run of frames.splice(0)) run();
    },
    get offset() {
      return offset;
    },
    get releases() {
      return releases;
    },
  };
}

test("既読線が画面端にある復元も可視帯実測後に合わせ、再起動ごとの端数加算を防ぐ", () => {
  const measuredBoundary = 8 * (664 / 7);
  let savedOffset = 0;
  for (let restart = 0; restart < 5; restart++) {
    const f = readRestoreFixture({
      url: "thread",
      viewPosition: 0,
      targetResponseNumber: 1,
      offsetWithinResponse: savedOffset,
      sourceReadPosition: {},
      readBoundaryResponseNumber: 9,
      readBoundaryViewportOffset: measuredBoundary - savedOffset,
    });
    f.measured(0);
    assert.equal(f.refs.restoreCompletedRef.current, false);
    assert.equal(f.releases, 0);
    f.measureRange(measuredBoundary);
    f.load();
    f.frame();
    assert.equal(f.releases, 1);
    assert.equal(f.refs.restoreCompletedRef.current, true);
    assert.ok(Math.abs(f.offset) < 0.000001);
    savedOffset = f.offset;
  }
});

test("既読線を使わない先頭表示は余分な再配置を待たず完了する", () => {
  const f = readRestoreFixture({
    url: "thread",
    viewPosition: 0,
    targetResponseNumber: 1,
    offsetWithinResponse: 0,
    sourceReadPosition: null,
    readBoundaryResponseNumber: null,
    readBoundaryViewportOffset: null,
  });
  f.measured(0);
  assert.equal(f.refs.restoreCompletedRef.current, true);
});

test("Androidの先頭固定時は全件実測と補正完了後の最初の静止フレームで表示する", () => {
  const f = listFixture();
  f.layout.atStart = true;
  f.layout.observed = true;
  f.load.contentReadyCacheKeysRef.current.add("a");
  f.schedule();
  f.frame();
  assert.equal(f.notifications, 0);
  f.load.contentReadyCacheKeysRef.current.add("b");
  f.layout.correctionPending = true;
  f.frame();
  assert.equal(f.notifications, 0);
  f.layout.correctionPending = false;
  f.layout.revision++;
  f.frame();
  assert.equal(f.notifications, 0);
  f.frame();
  assert.equal(f.notifications, 1);
  f.frame();
  assert.equal(f.notifications, 1);
});

for (const platform of ["android", "web"]) {
  test(`${platform}先頭の実測commitは未準備の本文や補正を待ち、RAFと二重に通知しない`, () => {
    const f = listFixture({ platform, androidAtomicPlacement: platform === "android" });
    f.layout.atStart = true;
    f.schedule();
    f.load.contentReadyCacheKeysRef.current.add("a");
    f.load.checkCommittedStart();
    f.layout.observed = true;
    f.load.checkCommittedStart();
    f.load.contentReadyCacheKeysRef.current.add("b");
    f.layout.correctionPending = true;
    f.load.checkCommittedStart();
    f.layout.correctionPending = false;
    f.commit(false);
    f.load.checkCommittedStart();
    assert.equal(f.notifications, 0);
    f.commit(true);
    f.load.checkCommittedStart();
    assert.equal(f.notifications, 1);
    f.load.checkCommittedStart();
    f.frame();
    f.frame();
    assert.equal(f.notifications, 1);
    assert.equal(f.pendingFrames, 0);
  });
}
test("途中位置とnative補正がないときは実測commitで静止待ちを省略しない", () => {
  for (const androidAtomicPlacement of [true, false]) {
    const f = listFixture({ androidAtomicPlacement });
    f.layout.atStart = !androidAtomicPlacement;
    f.layout.observed = true;
    f.load.contentReadyCacheKeysRef.current.add("a").add("b");
    f.schedule();
    f.load.checkCommittedStart();
    assert.equal(f.notifications, 0);
    assert.equal(f.pendingFrames, 1);
  }
});

test("初回準備が長引く間は監視を止め、遅れた通知から一度だけ再開する", () => {
  for (const missing of ["content", "data", "measurement", "correction"]) {
    const f = listFixture();
    f.commit(missing !== "data");
    f.layout.observed = missing !== "measurement";
    f.layout.correctionPending = missing === "correction";
    f.load.contentReadyCacheKeysRef.current.add("a");
    if (missing !== "content") f.load.contentReadyCacheKeysRef.current.add("b");
    f.schedule();
    for (let i = 0; i < 100; i++) f.frame();
    assert.equal(f.notifications, 0);
    assert.equal(f.pendingFrames, 0);
    if (missing === "data") f.commit(true);
    else {
      f.load.contentReadyCacheKeysRef.current.add("b");
      f.layout.observed = true;
      f.layout.correctionPending = false;
      f.load.scheduleReadiness();
      f.load.scheduleReadiness();
    }
    assert.equal(f.pendingFrames, 1);
    f.frame();
    assert.equal(f.notifications, 0);
    f.frame();
    assert.equal(f.notifications, 1);
    f.unmount();
    assert.equal(f.pendingFrames, 0);
  }
});
