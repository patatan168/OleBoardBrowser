/** 親の更新でnativeジェスチャーへ渡す関数を変えず、配信先は最新commitへ更新する。 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const source = ts.createSourceFile(
  "scrollbar.tsx",
  readFileSync(new URL("./ThreadActivityScrollbar.tsx", import.meta.url), "utf8"),
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TSX,
);
const initializers = new Map();
let updateCallbacks;
let reaction;
const visit = (node) => {
  if (ts.isVariableDeclaration(node) && node.initializer)
    initializers.set(node.name.getText(source), node.initializer.getText(source));
  if (ts.isCallExpression(node) && node.expression.getText(source) === "useLayoutEffect") {
    const effect = node.arguments[0];
    const findAssignment = (child) => {
      if (ts.isBinaryExpression(child) && child.left.getText(source) === "scrollCallbacksRef.current")
        updateCallbacks = effect.getText(source);
      ts.forEachChild(child, findAssignment);
    };
    findAssignment(effect);
  }
  if (ts.isCallExpression(node) && node.expression.getText(source) === "useAnimatedReaction")
    reaction = node.getText(source);
  ts.forEachChild(node, visit);
};
visit(source);

test("つまみの寸法計算は、次の描画か離指時に最新の1件だけを読む", () => {
  const frames = new Map();
  let frameId = 0;
  let reads = 0;
  const context = vm.createContext({
    useCallback: (callback) => callback,
    requestAnimationFrame: (callback) => {
      frameId += 1;
      frames.set(frameId, callback);
      return frameId;
    },
    cancelAnimationFrame: (id) => frames.delete(id),
    pendingMetricsRef: { current: null },
    metricsFrameRef: { current: null },
    metricsRef: { current: null },
    lastDispatchedScrollIndexRef: { current: null },
    freshMetricsPositionKeyRef: { current: null },
    positionReadyRef: { current: true },
    positionKeyRef: { current: "thread" },
    draggingRef: { current: true },
    updateThumb: () => {},
  });
  const load = (name) =>
    vm.runInContext(
      ts.transpileModule(`(${initializers.get(name)})`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } })
        .outputText,
      context,
    );
  context.dispatchPendingScrollIndex = () => assert.fail("実つまみの入力はない");
  context.flushPendingMetrics = load("flushPendingMetrics");
  const scheduleMetricsUpdate = load("scheduleMetricsUpdate");
  const read = (contentHeight) => () => {
    reads += 1;
    return { contentHeight };
  };
  scheduleMetricsUpdate(read(100));
  scheduleMetricsUpdate(read(110));
  assert.equal(frames.size, 0);
  assert.equal(reads, 0);
  context.draggingRef.current = false;
  context.flushPendingMetrics();
  assert.equal(context.metricsRef.current.contentHeight, 110);
  scheduleMetricsUpdate(read(120));
  scheduleMetricsUpdate(read(130));
  assert.equal(frames.size, 1);
  assert.equal(reads, 1);
  frames.get(frameId)();
  assert.equal(context.metricsRef.current.contentHeight, 130);
  assert.equal(reads, 2);
});

/** useCallbackの依存比較を保ち、別renderのクロージャーとcommit後のrefを接続する。 */
function fixture() {
  const slots = [];
  const pending = { current: null };
  const callbacks = { current: null };
  const target = { current: 42 };
  const shared = (value) => ({
    get: () => value,
    set: (next) => {
      value = next;
    },
  });
  const active = shared(false);
  const top = shared(0);
  const sample = shared(null);
  const generation = shared(1);
  const sampled = shared(0);
  const toJS = [];
  const toUI = [];
  const nativeRequest = { current: null };
  const frames = new Map();
  let frameId = 0;
  const gestureEvents = {};
  const pan = {};
  for (const name of ["enabled", "maxPointers", "activeOffsetY", "failOffsetX", "shouldCancelWhenOutside"])
    pan[name] = () => pan;
  for (const name of ["onBegin", "onStart", "onUpdate", "onFinalize"]) {
    pan[name] = (callback) => {
      gestureEvents[name] = callback;
      return pan;
    };
  }
  const stable = {
    scrollCallbacksRef: callbacks,
    onInteractionStart: undefined,
    scrollDispatchTimerRef: { current: null },
    pendingScrollIndexRef: pending,
    nativeScrollRequestGenerationRef: nativeRequest,
    ownedThumbSampleRef: { current: null },
    lastDispatchedScrollIndexRef: { current: null },
    lastScrollDispatchAtRef: { current: 0 },
    performance: { now: () => 1 },
    traceThreadLayout() {},
    isThreadLayoutTraceEnabled: () => false,
    nativeDragActive: active,
    nativeDragGeneration: generation,
    nativeThumbTopSample: {
      getBlocking: () => (active.get() ? (sample.get() ?? top.get()) : null),
      setBlocking: sample.set,
    },
    nativeSampledThumbTop: sampled,
    nativeThumbFrame: shared(null),
    pendingNativeThumbTop: shared(0),
    nativeDragStartPageY: shared(0),
    nativeDragStartThumbTop: shared(0),
    thumbTop: top,
    thumbTopRef: { current: 0 },
    thumbPositionResolved: true,
    NATIVE_THUMB_DRAG_ACTIVATION_DISTANCE: 6,
    NATIVE_HORIZONTAL_GESTURE_CANCEL_DISTANCE: 10,
    Gesture: { Pan: () => pan },
    resolveNativeThumbTop: (y) => y,
    useMemo: (create) => create(),
    cancelAnimation() {},
    requestAnimationFrame: (callback) => {
      const id = frameId++;
      frames.set(id, callback);
      return id;
    },
    cancelAnimationFrame: (id) => frames.delete(id),
    COALESCE_NATIVE_THUMB_COMMANDS: true,
    scheduleOnUI: (callback, ...args) => toUI.push(() => callback(...args)),
    runOnJS:
      (callback) =>
      (...args) =>
        toJS.push(() => callback(...args)),
    useAnimatedReaction: (prepare, notify) => () => notify(prepare()),
    commitNativeThumbTop: (value) => {
      pending.current = value;
    },
    trackHeightRef: { current: 1024 },
    thumbHeightRef: { current: 24 },
    metricsRef: { current: { totalCount: 1001 } },
    clamp: (value, min, max) => Math.min(max, Math.max(min, value)),
    flushScrollIndex() {},
    cancelStationaryJump() {},
    cancelMetricsUpdate() {},
    nativeTouchRef: { current: null },
    dragStartThumbTopRef: { current: 0 },
    getThreadScrollbarCurrentIndex: () => 42,
    dragTargetIndexRef: target,
    dragStartTouchPageYRef: { current: null },
    dragSettleTimerRef: { current: null },
    draggingRef: { current: true },
    flushPendingMetrics() {},
    ANDROID_DRAG_SETTLE_DURATION: 160,
    SCROLLBAR_LIST_DISPATCH_INTERVAL_MS: 16,
    THUMB_CATCH_UP_MS: Number(initializers.get("THUMB_CATCH_UP_MS")),
    DISTANT_THUMB_PREVIEW_MS: Number(initializers.get("DISTANT_THUMB_PREVIEW_MS")),
    THUMB_AFTER_SCROLL_MS: Number(initializers.get("THUMB_AFTER_SCROLL_MS")),
    scrolledSinceDispatchRef: { current: false },
    pendingMetricsRef: { current: null },
    Platform: { OS: "android" },
    setTimeout: () => 1,
    clearTimeout() {},
  };
  const run = (text, context) =>
    vm.runInContext(
      ts.transpileModule(`(${text})`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText,
      context,
    );
  return {
    pending,
    active,
    top,
    generation,
    sampled,
    toJS,
    toUI,
    sample,
    frames,
    gestureEvents,
    render(props) {
      let slot = 0;
      callbacks.current ??= props;
      const context = vm.createContext({
        ...stable,
        ...props,
        useCallback(fn, deps) {
          const index = slot++;
          const previous = slots[index];
          if (!previous || !deps.every((value, offset) => Object.is(value, previous.deps[offset])))
            slots[index] = { fn, deps };
          return slots[index].fn;
        },
      });
      const handlers = {};
      for (const name of [
        "acknowledgeNativeThumbPosition",
        "dispatchPendingScrollIndex",
        "scheduleMetricsUpdate",
        "scheduleScrollIndex",
        "finishDrag",
        "beginNativeThumbDrag",
        "requestNativeThumbScroll",
        "finishNativeThumbDrag",
        "publishNativeThumbFrame",
        "cancelNativeThumbFrame",
      ])
        context[name] = handlers[name] = run(initializers.get(name), context);
      handlers.react = run(reaction, context);
      run(initializers.get("nativeThumbGesture"), context);
      if (updateCallbacks) run(updateCallbacks, context)();
      return handlers;
    },
  };
}

test("配信・離指関数は親のcallback変更でも同一で、待機中の配信は最新commitを使う", () => {
  const f = fixture();
  const calls = [];
  const first = f.render({
    onInteractionStart: () => calls.push(["old begin"]),
    onScrollToIndex: (index) => calls.push(["old scroll", index]),
    onDragEnd: (index) => calls.push(["old end", index]),
  });
  const second = f.render({
    onInteractionStart: () => calls.push(["new begin"]),
    onScrollToIndex: (index) => calls.push(["new scroll", index]),
    onDragEnd: (index) => calls.push(["new end", index]),
  });
  assert.equal(
    second.dispatchPendingScrollIndex,
    first.dispatchPendingScrollIndex,
    "native gestureから使う配信処理を再生成しない",
  );
  assert.equal(second.finishDrag, first.finishDrag, "離指処理も最新propsへ差し替えるために再生成しない");
  assert.equal(second.beginNativeThumbDrag, first.beginNativeThumbDrag);
  first.beginNativeThumbDrag(10);
  f.pending.current = 21;
  first.dispatchPendingScrollIndex();
  first.finishDrag();
  assert.deepEqual(
    calls,
    [["new begin"], ["new scroll", 21], ["new end", 42]],
    "既に待機している処理も古いcallbackを呼ばない",
  );
});

test("同一フレームの移動は最後の座標を描き、離指は未描画の移動を取り消す", () => {
  const f = fixture();
  f.render({ onScrollToIndex() {}, onDragEnd() {} });
  f.gestureEvents.onBegin({ absoluteY: 0 });
  f.gestureEvents.onStart();
  f.gestureEvents.onUpdate({ absoluteY: 90 });
  f.gestureEvents.onUpdate({ absoluteY: 30 });
  assert.equal(f.frames.size, 1);
  assert.equal(f.top.get(), 0);
  const [id, frame] = f.frames.entries().next().value;
  f.frames.delete(id);
  frame();
  assert.equal(f.top.get(), 30);
  assert.equal(f.sample.get(), 30);

  f.gestureEvents.onUpdate({ absoluteY: 50 });
  f.gestureEvents.onFinalize({ absoluteY: 64 });
  assert.equal(f.frames.size, 0);
  assert.equal(f.top.get(), 64);
  assert.equal(f.sample.get(), null);
});

test("処理中の反転は最新座標で配信し、完了待ちの間に位置が進んだら再度通知する", () => {
  const f = fixture();
  const calls = [];
  const { react, dispatchPendingScrollIndex } = f.render({
    onScrollToIndex: (index) => calls.push(index),
    onDragEnd() {},
  });
  f.active.set(true);
  f.top.set(200);
  react();
  f.top.set(900);
  react();
  f.top.set(400);
  react();
  assert.equal(f.toJS.length, 1);
  f.toJS.shift()();
  dispatchPendingScrollIndex();
  assert.deepEqual(calls, [400]);
  f.top.set(300);
  react();
  assert.equal(f.toJS.length, 0);
  f.toUI.shift()();
  react();
  assert.equal(f.toJS.length, 1);
  f.toJS.shift()();
  dispatchPendingScrollIndex();
  assert.deepEqual(calls, [400, 300]);
  f.generation.set(2);
  f.sampled.set(220);
  f.toUI.shift()();
  assert.equal(f.sampled.get(), 220, "前回の操作の完了が次の操作の通知状態を書き換えない");
});

test("離指後に古い座標を配信せず、最終位置が待機中の座標を置き換える", () => {
  const f = fixture();
  const calls = [];
  const { react, dispatchPendingScrollIndex, finishNativeThumbDrag } = f.render({
    onScrollToIndex: (index) => calls.push(index),
    onDragEnd() {},
  });
  f.active.set(true);
  f.top.set(777);
  react();
  f.toJS.shift()();
  f.active.set(false);
  dispatchPendingScrollIndex();
  assert.deepEqual(calls, []);
  finishNativeThumbDrag(222);
  dispatchPendingScrollIndex();
  assert.deepEqual(calls, [222]);
});

test("Androidの実つまみは最新座標だけを使い、終了済みの操作による通知を捨てる", () => {
  const f = fixture();
  const received = [];
  const requests = [];
  const ownedThumbSampleRef = { current: null };
  let currentTop = 400;
  const { dispatchPendingScrollIndex, finishNativeThumbDrag } = f.render({
    ownedThumbSampleRef,
    ownedThumbModule: {
      takeOwnedThumbTop(tag, generation) {
        requests.push([tag, generation]);
        return currentTop;
      },
    },
    onScrollToIndex: (index) => received.push(index),
    onDragEnd() {},
  });
  f.pending.current = 120;
  ownedThumbSampleRef.current = { tag: 42, generation: 1 };
  dispatchPendingScrollIndex();
  assert.deepEqual(received, [400]);
  assert.equal(ownedThumbSampleRef.current, null);

  f.pending.current = 390;
  ownedThumbSampleRef.current = { tag: 42, generation: 1 };
  currentTop = null;
  dispatchPendingScrollIndex();
  assert.deepEqual(received, [400]);
  assert.deepEqual(requests, [
    [42, 1],
    [42, 1],
  ]);

  f.pending.current = 410;
  ownedThumbSampleRef.current = { tag: 42, generation: 1 };
  finishNativeThumbDrag(725);
  dispatchPendingScrollIndex();
  assert.deepEqual(received, [400, 725]);
  assert.deepEqual(requests, [
    [42, 1],
    [42, 1],
  ]);
});

test("実つまみの離指は保留中のプレビューを破棄し、最終確定を一度だけ通知する", () => {
  const f = fixture();
  const preview = [];
  const finished = [];
  const ownedThumbSampleRef = { current: { tag: 42, generation: 1 } };
  const { dispatchPendingScrollIndex, finishNativeThumbDrag, scheduleScrollIndex } = f.render({
    ownedThumbSampleRef,
    ownedThumbModule: { takeOwnedThumbTop: () => 400 },
    onScrollToIndex: (index) => preview.push(index),
    onDragEnd: (index) => finished.push(index),
  });
  scheduleScrollIndex(120);
  assert.deepEqual(preview, []);
  dispatchPendingScrollIndex();
  assert.deepEqual(preview, [400]);
  f.pending.current = 410;
  ownedThumbSampleRef.current = { tag: 42, generation: 1 };
  finishNativeThumbDrag(725, true);
  dispatchPendingScrollIndex();
  assert.deepEqual(preview, [400]);
  assert.deepEqual(finished, [725]);
});

test("Androidの実つまみは配信が遅れたら即時に最新位置を読み、通常の入力はまとめる", () => {
  const f = fixture();
  let now = 64;
  let top = 300;
  const sample = { tag: 42, generation: 1 };
  const ownedThumbSampleRef = { current: sample };
  const calls = [];
  const timers = [];
  const { scheduleScrollIndex } = f.render({
    ownedThumbSampleRef,
    ownedThumbModule: { takeOwnedThumbTop: () => top },
    performance: { now: () => now },
    setTimeout(callback, delay) {
      timers.push({ callback, delay });
      return timers.length;
    },
    onScrollToIndex: (index) => calls.push(index),
    onDragEnd() {},
  });
  scheduleScrollIndex(200);
  assert.deepEqual(calls, [300]);
  assert.equal(timers.length, 0);
  now = 68;
  ownedThumbSampleRef.current = sample;
  scheduleScrollIndex(350);
  now = 72;
  scheduleScrollIndex(400);
  assert.equal(timers.length, 1);
  assert.equal(timers[0].delay, 44);
  assert.deepEqual(calls, [300]);
  top = 450;
  now = 112;
  timers[0].callback();
  assert.deepEqual(calls, [300, 450]);
  now = 132;
  ownedThumbSampleRef.current = sample;
  scheduleScrollIndex(500);
  assert.equal(timers[1].delay, 28);
  assert.deepEqual(calls, [300, 450]);
});

test("実つまみは一覧のスクロール通知後だけ次の配信を早め、同じ通知を再利用しない", () => {
  const f = fixture();
  let now = 100;
  const sample = { tag: 4, generation: 1 };
  const ownedThumbSampleRef = { current: sample };
  const calls = [];
  const timers = [];
  const { scheduleScrollIndex, scheduleMetricsUpdate } = f.render({
    ownedThumbSampleRef,
    ownedThumbModule: { takeOwnedThumbTop: () => now },
    clearTimeout(id) {
      timers.splice(id - 1, 1);
    },
    performance: { now: () => now },
    setTimeout(callback) {
      timers.push(callback);
      return timers.length;
    },
    onScrollToIndex: (index) => calls.push(index),
    onDragEnd() {},
  });
  const read = () => assert.fail("ドラッグ中に寸法の再計算はしない");
  scheduleScrollIndex(100);
  scheduleMetricsUpdate(read);
  now = 120;
  ownedThumbSampleRef.current = sample;
  scheduleScrollIndex(120);
  assert.deepEqual(calls, [100]);
  scheduleMetricsUpdate(read);
  assert.equal(timers.length, 1);
  now = 122;
  scheduleMetricsUpdate(read, true);
  assert.deepEqual(calls, [100, 122]);
  assert.equal(timers.length, 0);
  scheduleMetricsUpdate(read, true);
  now = 140;
  ownedThumbSampleRef.current = sample;
  scheduleScrollIndex(140);
  assert.deepEqual(calls, [100, 122, 140]);
  assert.equal(timers.length, 0);
  now = 160;
  ownedThumbSampleRef.current = sample;
  scheduleScrollIndex(160);
  assert.equal(timers.length, 1);
});

test("Androidの長いスレッドは自走時だけつまみの描画を画素に揃え、操作用の精度は保つ", () => {
  const values = [];
  const context = vm.createContext({
    useCallback: (callback) => callback,
    trackHeightRef: { current: 105 },
    metricsRef: { current: { contentHeight: 1050, viewportHeight: 100, totalCount: 500 } },
    hasResolvedThumbMetrics: () => true,
    getThreadScrollbarThumbHeight: () => 25,
    getThreadScrollbarThumbProgress: () => 0.007,
    MIN_THUMB_VISUAL_HEIGHT: 20,
    SMALL_THREAD_SMOOTHING_MAX_RESPONSES: 50,
    THUMB_FOLLOW_DURATION: 65,
    rangeHeightRef: { current: null },
    thumbHeightRef: { current: 25 },
    thumbTopRef: { current: 0 },
    lastMaximumTravel: { current: 80 },
    maximumThumbTravel: {},
    positionReadyRef: { current: false },
    lastThumbPixel: { current: null },
    Platform: { OS: "android" },
    PixelRatio: { get: () => 2.625 },
    autoScrolling: true,
    cancelAnimation: () => {},
    thumbTop: { set: (value) => values.push(value) },
    withTiming: () => "timing",
    withSpring: () => "spring",
  });
  const update = vm.runInContext(
    ts.transpileModule(`(${initializers.get("updateThumb")})`, {
      compilerOptions: { target: ts.ScriptTarget.ES2022 },
    }).outputText,
    context,
  );
  update(true);
  update(true);
  assert.deepEqual(values, [1 / 2.625]);
  assert.equal(context.thumbTopRef.current, 0.56);
  context.getThreadScrollbarThumbProgress = () => 0.1;
  context.autoScrolling = false;
  update(true);
  assert.equal(values.at(-1), "timing");
  context.autoScrolling = true;
  context.metricsRef.current.totalCount = 10;
  context.getThreadScrollbarThumbProgress = () => 0.2;
  update(true);
  assert.equal(values.at(-1), "spring");
  context.metricsRef.current.totalCount = 500;
  context.Platform.OS = "ios";
  update(true);
  assert.equal(values.at(-1), "timing");
});

test("自走中だけ大きな可視範囲の帯を直接描き、手動では従来のキャッシュを保つ", () => {
  const cacheThumb = new vm.Script(initializers.get("cacheThumb"));
  const cached = (rangeHeight, autoScrolling) =>
    cacheThumb.runInNewContext({ rangeHeight, autoScrolling, MIN_THUMB_VISUAL_HEIGHT: 24 });
  assert.equal(cached(null, false), false);
  assert.equal(cached(null, true), false);
  assert.equal(cached(1, true), true);
  assert.equal(cached(12, true), false);
  assert.equal(cached(18, true), false);
  assert.equal(cached(18, false), true);
});

test("遠い中間位置は直前の配置通知で割り込まず、実行時の座標だけを読み直す", () => {
  const f = fixture();
  let now = 100;
  const ownedThumbSampleRef = { current: { tag: 4, generation: 1 } };
  const calls = [];
  const timers = [];
  let top = 50;
  const { scheduleScrollIndex, scheduleMetricsUpdate } = f.render({
    ownedThumbSampleRef,
    metricsRef: { current: { totalCount: 1001, firstVisibleIndex: 0, lastVisibleIndex: 5 } },
    ownedThumbModule: { takeOwnedThumbTop: () => top },
    performance: { now: () => now },
    setTimeout(callback, delay) {
      timers.push({ callback, delay });
      return timers.length;
    },
    onScrollToIndex: (index) => calls.push(index),
    onDragEnd() {},
  });
  scheduleScrollIndex(50);
  now = 120;
  ownedThumbSampleRef.current = { tag: 4, generation: 1 };
  scheduleScrollIndex(150);
  scheduleMetricsUpdate(() => assert.fail(), true);
  assert.deepEqual(calls, [50]);
  assert.equal(timers[0].delay, 44);
  top = 350;
  now = 164;
  timers[0].callback();
  assert.deepEqual(calls, [50, 350]);
});
