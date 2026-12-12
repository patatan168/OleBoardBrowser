/** native Panの実コールバックを動かし、縦ドラッグ後の曲げ認識と通常スクロールを検証する。 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import * as edgeNavigation from "../../functions/thread/edgeNavigationGesture.ts";

const source = ts.createSourceFile(
  "navigation.tsx",
  readFileSync(new URL("./useThreadNavigation.tsx", import.meta.url), "utf8"),
  ts.ScriptTarget.Latest,
  true,
);
let initializer;
const visit = (node) => {
  if (ts.isVariableDeclaration(node) && node.name.getText(source) === "edgeNavigationGesture")
    initializer = node.initializer;
  ts.forEachChild(node, visit);
};
visit(source);
assert.ok(initializer);
const code = ts.transpileModule(`(${initializer.getText(source)})`, {
  compilerOptions: { target: ts.ScriptTarget.ES2022 },
}).outputText;

/** Gesture Handlerの開始・失敗条件だけを再現し、製品側の軌道判定は差し替えない。 */
function perform(points, deliverMoves = true, platform = "android") {
  const options = {},
    handlers = {},
    completed = [],
    shown = [];
  const gesture = new Proxy(
    {},
    {
      get:
        (_, name) =>
        (...args) => {
          if (String(name).startsWith("on")) handlers[name] = args[0];
          else options[name] = args[0];
          return gesture;
        },
    },
  );
  const shared = (value) => ({
    get: () => value,
    set: (next) => {
      value = next;
    },
  });
  const createGesture = () => gesture;
  vm.runInNewContext(code, {
    ...edgeNavigation,
    useMemo: (run) => run(),
    Gesture: { Pan: createGesture },
    Platform: { OS: platform },
    interactionSettings: { edgeNavigationGestureEnabled: true, edgeNavigationGestureDistance: 32 },
    nativeEdgeNavigationPhase: shared(0),
    nativeEdgeNavigationPath: shared(null),
    runOnJS: (run) => run,
    scheduleOnRN: (run, ...args) => run(...args),
    finishNativeEdgeNavigationGesture: (phase) => completed.push(phase),
    showNativeEdgeNavigationPhase: (phase) => shown.push(phase),
  });
  let active = false,
    failed = false;
  const event = ([x, y]) => ({
    translationX: x - points[0][0],
    translationY: y - points[0][1],
    absoluteX: x,
    absoluteY: y,
    numberOfTouches: 1,
    allTouches: [{ absoluteX: x, absoluteY: y }],
  });
  let current = event(points[0]);
  const manager = {
    activate: () => {
      if (active) return;
      active = true;
      handlers.onStart?.(current);
    },
    fail: () => {
      failed = true;
      active = false;
    },
  };
  handlers.onBegin?.(current);
  handlers.onTouchesDown?.(current, manager);
  for (const point of points.slice(1)) {
    if (failed) break;
    current = event(point);
    if (deliverMoves) handlers.onTouchesMove?.(current, manager);
    if (!active && !options.manualActivation) {
      const bounds = options.failOffsetY;
      if (bounds && (current.translationY < bounds[0] || current.translationY > bounds[1])) manager.fail();
      else if (current.translationX > options.activeOffsetX) manager.activate();
    }
    if (active && deliverMoves) handlers.onUpdate?.(current);
  }
  handlers.onFinalize(current, active && !failed);
  return { completed: completed.filter((phase) => phase >= 2), finalized: completed, shown };
}

test("Webで無効なnative Panの終了通知が、続く曲げ操作を取り消さない", () => {
  assert.deepEqual(perform([[100, 800]], false, "web").finalized, []);
});

test("同じ指で縦にドラッグした後、右・上へ曲げても末尾命令を失わない", () => {
  const result = perform([
    [100, 800],
    [100, 720],
    [100, 640],
    [132, 640],
    [132, 560],
  ]);
  assert.deepEqual(result.completed, [2]);
  assert.deepEqual(result.shown, ["up"]);
});

test("縦ドラッグ後に右・下へ曲げる先頭操作も同じ経路を通す", () => {
  assert.deepEqual(
    perform([
      [100, 800],
      [100, 720],
      [132, 720],
      [132, 800],
    ]).completed,
    [3],
  );
});

test("通常の縦ドラッグ、斜め移動、右だけの操作では端へ移動しない", () => {
  for (const points of [
    [
      [100, 800],
      [100, 720],
      [100, 640],
    ],
    [
      [100, 800],
      [110, 768],
      [120, 736],
      [130, 704],
    ],
    [
      [100, 800],
      [100, 720],
      [132, 720],
    ],
  ])
    assert.deepEqual(perform(points).completed, []);
});

test("静止状態からの従来の右・上ジェスチャーを維持する", () => {
  assert.deepEqual(
    perform([
      [100, 800],
      [132, 800],
      [132, 720],
    ]).completed,
    [2],
  );
});

test("右折の観測がしきい値を越えて届いても、小さな横戻りで方向を失わない", () => {
  assert.deepEqual(
    perform([
      [100, 800],
      [140, 800],
      [139, 760],
    ]).completed,
    [2],
  );
});

test("サムネイルでも縦ドラッグ後の曲げだけを一度実行し、通常の横送りでは実行しない", () => {
  const jumps = [];
  const runtime = {
    interactionSettings: { edgeNavigationGestureEnabled: true, edgeNavigationGestureDistance: 32 },
    scrollMotionRef: { current: { measuredAt: 0, speed: 0 } },
    mediaEdgeNavigationTouchRef: { current: null },
    mediaGesturePressSuppressedUntilRef: { current: 0 },
    edgeNavigationJumpRef: { current: { up: () => jumps.push("up"), down: () => jumps.push("down") } },
  };
  const module = loadTypeScriptModule(new URL("./useThreadMediaGesture.ts", import.meta.url), {
    react: { useMemo: (run) => run() },
    "@/functions/thread/edgeNavigationGesture": edgeNavigation,
    "./threadScreenTiming": {
      EDGE_NAVIGATION_MAX_SCROLL_SPEED: 1,
      EDGE_NAVIGATION_SCROLL_SAMPLE_MAX_AGE: 100,
      MEDIA_GESTURE_PRESS_SUPPRESSION_DELAY: 300,
    },
  });
  const { mediaGestureTouchHandlers: handlers } = module.useThreadMediaGesture(runtime, {
    clearEdgeNavigationGesturePhase() {},
    updateEdgeNavigationGesturePhase() {},
  });
  handlers.onStart(100, 800);
  for (const [x, y] of [
    [100, 720],
    [132, 720],
    [132, 640],
  ])
    handlers.onMove(x, y);
  assert.equal(handlers.shouldSuppressPress(), true);
  handlers.onFinalize(true);
  assert.deepEqual(jumps, ["up"]);
  handlers.onStart(100, 800);
  for (const [x, y] of [
    [140, 800],
    [180, 800],
    [220, 800],
  ])
    handlers.onMove(x, y);
  handlers.onFinalize(true);
  assert.deepEqual(jumps, ["up"]);
});

test("移動通知が集約されても、開始・終了の確定座標で曲げを判定する", () => {
  assert.deepEqual(
    perform(
      [
        [100, 800],
        [140, 800],
        [139, 760],
      ],
      false,
    ).completed,
    [2],
  );
  assert.deepEqual(
    perform(
      [
        [100, 800],
        [132, 704],
        [160, 640],
      ],
      false,
    ).completed,
    [],
  );
});
