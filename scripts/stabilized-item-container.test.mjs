/** セルの実装を実行し、高さ保持・配置・診断の後始末を検証する。Native描画は実機で確認する。 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { getRemountLayoutMinimumHeight } from "../src/functions/thread/virtualizedRenderRange.ts";
import { loadTypeScriptModule } from "./helpers/loadTypeScriptModule.mjs";

const sourceText = await readFile(
  new URL("../src/components/thread/StabilizedItemContainer.tsx", import.meta.url),
  "utf8",
);
const source = ts.createSourceFile("cell.tsx", sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const components = source.statements.filter(
  (node) =>
    ts.isFunctionDeclaration(node) &&
    [
      "AnimatedPositionedItemContainer",
      "FabricCellLayoutAudit",
      "FabricPositionedItemContainer",
      "LegacyStabilizedItemContainer",
      "useCellLayoutAudit",
    ].includes(node.name?.text),
);
assert.equal(components.length, 5);
const constants = source.statements.filter(
  (node) =>
    ts.isVariableStatement(node) &&
    node.declarationList.declarations.some((declaration) =>
      ["REMOUNT_LAYOUT_STABILIZATION_MS", "ITEM_POSITION_TRANSITION_DURATION_MS", "StabilizedItemContainer"].includes(
        declaration.name.getText(source),
      ),
    ),
);
const output = ts.transpileModule(
  `${constants.map((node) => node.getText(source).replace(/^export /, "")).join("\n")}\n${components.map((node) => node.getText(source).replace(/^export /, "")).join("\n")}\nStabilizedItemContainer;`,
  { compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React } },
).outputText;

/** フックの状態とタイマーを保持して、再描画・解除・遅延応答を再現する。 */
function createRenderer(platform = "android", traceEnabled = false, atomic = false) {
  const slots = [],
    effects = [],
    animations = [],
    positionWrites = [],
    traces = [],
    measurements = [];
  const timers = new Map();
  const microtasks = [];
  let latestAnimatedStyle;
  let stateHookCalls = 0;
  let animatedStyleBuilds = 0;
  let sharedValueBuilds = 0;
  let cursor = 0,
    timerId = 0;
  const refHook = (value) => {
    const index = cursor++;
    slots[index] ??= { current: value };
    return slots[index];
  };
  const stateHook = (initial) => {
    stateHookCalls++;
    const index = cursor++;
    slots[index] ??= { value: typeof initial === "function" ? initial() : initial };
    return [
      slots[index].value,
      (value) => {
        slots[index].value = value;
      },
    ];
  };
  const effectHook = (effect, deps) => {
    const index = cursor++;
    if (slots[index]?.deps?.length === deps.length && deps.every((value, i) => Object.is(value, slots[index].deps[i])))
      return;
    slots[index]?.cleanup?.();
    const slot = { deps };
    slots[index] = slot;
    effects.push(() => {
      slot.cleanup = effect();
    });
  };
  let onResize;
  const host = { isConnected: true, measure: (callback) => measurements.push(callback) };
  const react = { useRef: refHook, useLayoutEffect: effectHook };
  const observedHeight = loadTypeScriptModule(
    new URL("../src/components/thread/useViewHeightMeasurement.web.ts", import.meta.url),
    { react },
    {
      ResizeObserver: class {
        constructor(callback) {
          onResize = callback;
        }
        observe() {}
        unobserve() {}
      },
    },
  );
  const { useCurrentLayoutHandler } = loadTypeScriptModule(
    new URL(
      platform === "web"
        ? "../src/components/thread/useCurrentLayoutHandler.web.ts"
        : "../src/components/thread/useCurrentLayoutHandler.ts",
      import.meta.url,
    ),
    { "./useViewHeightMeasurement.web": observedHeight },
  );
  const renderCell = vm.runInNewContext(output, {
    React: { createElement: (type, props, ...children) => ({ type, props: { ...props, children } }) },
    Animated: { View: "Animated.View" },
    View: "View",
    supportsNativeScrollCorrection: atomic,
    styles: {
      item: { position: "absolute", left: 0, right: 0 },
      stationaryPosition: { transform: [{ translateY: 0 }] },
    },
    Platform: { OS: platform },
    PixelRatio: { roundToNearestPixel: (value) => Math.round(value * 2.625) / 2.625 },
    useRef: refHook,
    useState: stateHook,
    useCallback: (callback) => callback,
    useEffect: effectHook,
    useLayoutEffect: effectHook,
    useCurrentLayoutHandler,
    useSharedValue: (initial) => {
      sharedValueBuilds++;
      const ref = refHook({
        currentValue: initial,
        get value() {
          return this.currentValue;
        },
        set value(value) {
          positionWrites.push(value);
          this.currentValue = value;
        },
      });
      return ref.current;
    },
    useAnimatedStyle: (calculate) => {
      animatedStyleBuilds++;
      latestAnimatedStyle = calculate;
      return calculate();
    },
    cancelAnimation: () => {},
    withTiming: (value) => {
      animations.push(value);
      return value;
    },
    Easing: { out: (value) => value, quad: "quad" },
    ReduceMotion: { System: "system" },
    getRemountLayoutMinimumHeight,
    isThreadLayoutTraceEnabled: () => traceEnabled,
    traceThreadLayout: (event, payload) => traces.push({ event, payload }),
    queueMicrotask: (run) => microtasks.push(run),
    setTimeout: (callback, delay) => {
      timers.set(++timerId, { callback, delay });
      return timerId;
    },
    clearTimeout: (id) => timers.delete(id),
  });
  return {
    animatedStyle: () => latestAnimatedStyle(),
    animatedStyleBuilds: () => animatedStyleBuilds,
    animations,
    positionWrites,
    sharedValueBuilds: () => sharedValueBuilds,
    stateHookCalls: () => stateHookCalls,
    deliverPositionUpdates(visual, target) {
      const positions = slots.filter(
        (slot) => slot.current && typeof slot.current === "object" && "currentValue" in slot.current,
      );
      positions[0].current.currentValue = visual;
      positions[1].current.currentValue = target;
    },
    traces,
    measurements,
    resize(height) {
      onResize([{ target: host, borderBoxSize: [{ blockSize: height }] }]);
    },
    timers,
    render(overrides = {}) {
      cursor = 0;
      let tree = renderCell({
        auditModelId: 1,
        expectedHeight: 200,
        animatePosition: false,
        children: "body",
        correctionDebt: 0,
        itemKey: "response-1",
        minimumMountHeight: undefined,
        stableMountHeight: undefined,
        top: 0,
        onLayout: () => {},
        ...overrides,
      });
      while (typeof tree.type === "function") {
        tree = tree.type({
          ...tree.props,
          children: tree.props.children.length === 1 ? tree.props.children[0] : tree.props.children,
        });
      }
      tree.props.ref.current = host;
      for (const effect of effects.splice(0)) effect();
      for (const run of microtasks.splice(0)) run();
      return tree;
    },
    advance(delay) {
      for (const [id, timer] of [...timers])
        if (timer.delay === delay) {
          timers.delete(id);
          timer.callback();
        }
    },
    unmount() {
      for (const slot of slots) slot.cleanup?.();
    },
  };
}

test("Webの遅延レイアウト通知は計測した時点のセルへ届く", () => {
  const renderer = createRenderer("web");
  const measured = [];
  renderer.render({ onLayout: () => measured.push("previous") });
  renderer.render({ onLayout: (event) => measured.push(event.nativeEvent.layout.height) });
  renderer.resize(72.4);
  renderer.unmount();
  renderer.resize(99);
  assert.deepEqual(measured, [72]);
});

test("実測済みのセルは再表示直後の高さを保持し120ms後に解除する", () => {
  const renderer = createRenderer();
  const props = { minimumMountHeight: 200, stableMountHeight: 180 };
  let tree = renderer.render(props);
  assert.equal(tree.props.style.at(-1).height, 180);
  assert.equal(tree.props.style.at(-1).overflow, "hidden");
  renderer.advance(120);
  tree = renderer.render(props);
  assert.equal(tree.props.style.at(-1), false);
  assert.equal(renderer.timers.size, 0);
});

test("推定高だけのセルは固定高にせず、同じマウント中の推定変更で保持をやり直さない", () => {
  const renderer = createRenderer();
  const first = renderer.render({ minimumMountHeight: 200 });
  assert.equal(first.props.style.at(-1).minHeight, 200);
  assert.equal(first.props.style.at(-1).height, undefined);
  const next = renderer.render({ minimumMountHeight: 300, stableMountHeight: 250 });
  assert.equal(next.props.style.at(-1).minHeight, 200);
  assert.equal(renderer.timers.size, 1);
});

test("Webでは高さ保持とピクセル丸めを適用せずonLayoutと子要素を引き渡す", () => {
  const renderer = createRenderer("web");
  const layouts = [];
  const child = { key: "body" };
  const tree = renderer.render({
    top: 100.2,
    correctionDebt: 3.1,
    minimumMountHeight: 200,
    stableMountHeight: 180,
    onLayout: (event) => layouts.push(event.nativeEvent.layout.height),
    children: child,
  });
  assert.equal(tree.props.style[1].top, 100.2 - 3.1);
  assert.equal(tree.props.style.at(-1), false);
  assert.equal(tree.props.onLayout, undefined);
  renderer.resize(72);
  assert.deepEqual(layouts, [72]);
  assert.equal(tree.props.children[0], child);
  assert.equal(renderer.timers.size, 0);
});

test("補正中は変位を即座にゼロにし、アニメーション再開時も古い位置から動かさない", () => {
  const renderer = createRenderer();
  renderer.render({ animatePosition: true, top: 100 });
  const stopped = renderer.render({ top: 200, correctionDebt: 12.7 });
  assert.equal(stopped.props.style[2].transform[0].translateY, Math.round((200 - 12.7) * 2.625) / 2.625);
  assert.equal(stopped.props.style[1].top, 0);
  const count = renderer.animations.length;
  const resumed = renderer.render({ animatePosition: true, top: 300 });
  assert.equal(resumed.props.style[2].transform[0].translateY, Math.round(300 * 2.625) / 2.625);
  assert.equal(renderer.animations.length, count);
  renderer.render({ animatePosition: true, top: 400 });
  assert.equal(renderer.animations.at(-1), 400);
});

test("アンマウント時に高さ保持タイマーと診断タイマーを解除する", () => {
  for (const minimumMountHeight of [undefined, 200]) {
    const renderer = createRenderer("android", true);
    renderer.render({ minimumMountHeight });
    assert.equal(renderer.timers.size, 1);
    renderer.unmount();
    assert.equal(renderer.timers.size, 0);
  }
});

test("旧レイアウトとアンマウント後の遅延計測結果を記録しない", () => {
  const renderer = createRenderer("android", true);
  renderer.render();
  renderer.advance(200);
  renderer.render({ auditModelId: 2, expectedHeight: 220 });
  renderer.measurements[0](0, 0, 300, 200);
  assert.equal(renderer.traces.length, 0);
  renderer.advance(200);
  renderer.measurements[1](0, 0, 300, 220);
  assert.equal(renderer.traces.length, 1);
  assert.equal(renderer.traces[0].payload.modelId, 2);
  renderer.unmount();
  renderer.measurements[1](0, 0, 300, 230);
  assert.equal(renderer.traces.length, 1);
});

test("Androidは配置を別送せず、停止後の位置変更だけをUI内で補間する", () => {
  const renderer = createRenderer();
  renderer.render({ top: 100 });
  renderer.render({ top: 200 });
  renderer.render({ top: 300 });
  assert.deepEqual(renderer.animations, []);
  renderer.render({ animatePosition: true, top: 400 });
  assert.deepEqual(renderer.animations, []);
  renderer.render({ animatePosition: true, top: 500 });
  assert.deepEqual(renderer.animations, [Math.round(500 * 2.625) / 2.625]);
  renderer.render({ animatePosition: false, top: 550 });
  renderer.render({ top: 600 });
  const resumed = renderer.render({ animatePosition: true, top: 700 });
  assert.equal(resumed.props.style[2].transform[0].translateY, Math.round(700 * 2.625) / 2.625);
  assert.deepEqual(renderer.animations, [Math.round(500 * 2.625) / 2.625]);
  assert.deepEqual(renderer.positionWrites, []);
});

test("既読線を外して補間を止めた後もUI側の更新が古い移動量を再適用しない", () => {
  const renderer = createRenderer();
  renderer.render({ animatePosition: true, top: 1000 });
  const stopped = renderer.render({ animatePosition: false, top: 966 });
  const expected = Math.round(966 * 2.625) / 2.625;
  assert.equal(stopped.props.style[2].transform[0].translateY, expected);
  assert.equal(renderer.animatedStyle().transform[0].translateY, expected);
  renderer.render({ animatePosition: false, top: 932 });
  assert.equal(renderer.animatedStyle().transform[0].translateY, Math.round(932 * 2.625) / 2.625);
});

test("停止後に古い位置・目標の更新が遅れて届いても表示座標を変えない", () => {
  const renderer = createRenderer();
  renderer.render({ animatePosition: true, top: 1000 });
  renderer.render({ animatePosition: false, top: 2000 });
  renderer.render({ animatePosition: true, top: 2000 });
  renderer.render({ animatePosition: true, top: 2000 });
  // 目標だけが先に届き、実位置の値がまだスクロール前を指している。
  renderer.deliverPositionUpdates(1000, 2000);
  assert.equal(renderer.animatedStyle().transform[0].translateY, 2000);
});

test("対応Androidでは補正解除をFabricの配置に含め、遅延したworkletがセルを動かさない", () => {
  const renderer = createRenderer("android", false, true);
  const base = {
    auditModelId: 1,
    expectedHeight: 100,
    animatePosition: true,
    children: null,
    itemKey: "1",
    minimumMountHeight: undefined,
    stableMountHeight: undefined,
    onLayout() {},
    top: 10000,
  };
  const before = renderer.render({ ...base, correctionDebt: -60 });
  const after = renderer.render({ ...base, correctionDebt: 0 });
  assert.equal(before.type, "View");
  assert.equal(after.type, "View");
  const offset = (tree) => tree.props.style.find((style) => style?.transform)?.transform[0].translateY;
  assert.ok(Math.abs(offset(before) - offset(after) - 60) < 0.5);
  assert.equal(renderer.animations.length, 0);
  assert.equal(renderer.sharedValueBuilds(), 0);
  assert.equal(renderer.animatedStyleBuilds(), 0);
  assert.equal(renderer.stateHookCalls(), 0, "直接配置は再マウント時の高さ保持stateを作らない");
});

test("対応Androidの独立計測は診断を有効にした場合だけ描画ツリーへ加える", () => {
  const ordinary = createRenderer("android", false, true).render();
  const traced = createRenderer("android", true, true).render();
  assert.equal(ordinary.props.children[1], null);
  assert.equal(traced.props.children[1].type.name, "FabricCellLayoutAudit");
  assert.equal(traced.props.children[1].props.containerRef, traced.props.ref);
});

test("自然高の縮小より先に後続の配置を公開せず、commitした外寸と一致させる", () => {
  const renderer = createRenderer("android", false, true);
  const measured = [];
  let ready = 0;
  const props = {
    expectedHeight: 900,
    onLayout: (event) => measured.push(event.nativeEvent.layout.height),
    onPlacementLayout: () => ready++,
  };
  const event = (height) => ({ nativeEvent: { layout: { height } } });
  const tree = renderer.render(props);
  tree.props.children[0].props.onLayout(event(180));
  tree.props.onLayout(event(900));
  assert.equal(measured.at(-1), 180);
  assert.equal(ready, 0);
  assert.equal(tree.props.style.find((style) => style?.height !== undefined).height, 900);
  const committed = renderer.render({ ...props, expectedHeight: 180 });
  committed.props.onLayout(event(180));
  assert.equal(ready, 1);
  assert.deepEqual(measured, [180], "実測値に外寸が追いつくだけなら自然高を再通知しない");
});

test("検索で再利用したセルは新しいonLayoutを待たず新世代へ配置完了を通知する", () => {
  const renderer = createRenderer("android", false, true);
  const heights = [];
  const onLayout = (event) => heights.push(event.nativeEvent.layout.height);
  const firstPlacements = [],
    nextPlacements = [];
  const first = renderer.render({ expectedHeight: 100, onLayout, onPlacementLayout: () => firstPlacements.push(1) });
  const event = { nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 100 } } };
  first.props.onLayout(event);
  first.props.children[0].props.onLayout(event);
  first.props.onLayout(event);
  first.props.children[0].props.onLayout(event);
  assert.equal(firstPlacements.length, 1);
  renderer.render({
    auditModelId: 2,
    top: 500,
    expectedHeight: 100,
    onLayout,
    onPlacementLayout: () => nextPlacements.push(2),
  });
  assert.deepEqual(nextPlacements, [2]);
  assert.deepEqual(heights, [100, 100, 100], "通知先が同じでも新しいモデルへ自然高を渡す");
});

test("Fabricでは重いセルも待機せず自然高を通知し、再通知は数値だけを持つ", () => {
  const renderer = createRenderer("android", false, true);
  const measured = [];
  const props = {
    expectedHeight: 900,
    stableMountHeight: 900,
    minimumMountHeight: 900,
    onLayout: (event) => measured.push(event),
  };
  const event = {
    _targetInst: { oldFiber: true },
    nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 180 } },
    persist: () => assert.fail("計測イベントを保存した"),
  };
  renderer.render(props).props.children[0].props.onLayout(event);
  assert.equal(measured.length, 1);
  event.nativeEvent.layout.height = 0;
  renderer.advance(120);
  renderer.render(props);
  assert.ok(measured.length >= 1);
  assert.deepEqual(JSON.parse(JSON.stringify(measured[0])), {
    nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 180 } },
  });
  assert.notEqual(measured[0].nativeEvent, event.nativeEvent);
});

test("既読線を付け替えたセルへ、旧キャッシュキーの自然高を再送しない", () => {
  const renderer = createRenderer("android", false, true);
  const firstHeights = [];
  const nextHeights = [];
  const layout = (height) => ({ nativeEvent: { layout: { x: 0, y: 0, width: 300, height } } });
  const first = renderer.render({
    layoutCacheKey: "response",
    expectedHeight: 120,
    onLayout: (event) => firstHeights.push(event.nativeEvent.layout.height),
  });
  first.props.children[0].props.onLayout(layout(120));
  const updated = renderer.render({
    layoutCacheKey: "response-with-read-marker",
    expectedHeight: 156,
    onLayout: (event) => nextHeights.push(event.nativeEvent.layout.height),
  });
  assert.deepEqual(firstHeights, [120]);
  assert.deepEqual(nextHeights, []);
  updated.props.children[0].props.onLayout(layout(154));
  assert.deepEqual(nextHeights, [154]);
});
