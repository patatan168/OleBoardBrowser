/** バーのタップ・離指で同じ小数位置を保持し、遅延した整数レスへの再移動を防ぐ。 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const source = ts.createSourceFile(
  "controller.ts",
  readFileSync(new URL("./useThreadScrollController.ts", import.meta.url), "utf8"),
  ts.ScriptTarget.Latest,
  true,
);
const initializers = new Map();
/** 実装内のコールバックを、実際の呼び出し順のまま検証するため取り出す。 */
function visit(node) {
  if (ts.isVariableDeclaration(node) && node.initializer)
    initializers.set(node.name.getText(), node.initializer.getText());
  ts.forEachChild(node, visit);
}
visit(source);
visit(
  ts.createSourceFile(
    "core.ts",
    readFileSync(new URL("./useThreadScreenCore.ts", import.meta.url), "utf8"),
    ts.ScriptTarget.Latest,
    true,
  ),
);

/** native移動を記録し、非同期移動の完了と別操作による無効化も再現する。 */
function fixture({ layoutsAvailable = true, restoring = false } = {}) {
  const moves = [];
  const timers = [];
  const completions = [];
  let finished = 0;
  let restoreInterrupts = 0;
  let gestureInterrupts = 0;
  let postedCancellations = 0;
  const noop = () => {};
  const gesture = { current: { active: false } };
  const context = vm.createContext({
    useCallback: (fn) => fn,
    Platform: { OS: "android" },
    cancelPostedResponseGestureProtection: () => {
      gestureInterrupts++;
      gesture.current.active = false;
    },
    scrollGestureLifecycleRef: gesture,
    listScrollActiveRef: { current: false },
    postedResponseGestureSessionIdRef: { current: null },
    pullUpGestureRef: { current: null },
    postedResponseDispatchRef: {
      current: (event) => {
        assert.equal(event.type, "cancelled");
        postedCancellations++;
      },
    },
    pendingLatestJumpRef: { current: true },
    restoreCompletedRef: { current: !restoring },
    initialEndRestoreRuntimeRef: { current: restoring ? {} : null },
    interruptInitialEndRestoreAtCurrentPosition: () => {
      restoreInterrupts++;
      context.restoreCompletedRef.current = true;
      context.initialEndRestoreRuntimeRef.current = null;
    },
    searchVisible: false,
    searchRestorePendingRef: { current: false },
    discardSearchReturnPosition: noop,
    cancelSearchAnchorRequest: noop,
    displayedDatRef: { current: Array(100) },
    activeScrollbarTargetRef: { current: null },
    pendingScrollbarTargetRef: { current: null },
    scrollbarSettleTokenRef: { current: 0 },
    listViewportHeightRef: { current: 712 },
    listContentHeightRef: { current: 10000 },
    listRef: {
      current: {
        prepareScrollTarget: noop,
        getLayout: (index) =>
          !layoutsAvailable ? undefined : index === 10 ? { y: 1000, height: 100 } : { y: 1100, height: 600 },
        scrollToOffset: (input) => moves.push({ ...input }),
        scrollToIndex: (input) => {
          moves.push({ ...input });
          return new Promise((resolve) => completions.push(resolve));
        },
        recomputeViewableItems: noop,
        scrollToStart: (input) => moves.push({ start: true, ...input }),
      },
    },
    handleListScrollEnd: () => finished++,
    invalidateScrollbarScroll: () => {
      context.scrollbarSettleTokenRef.current++;
      context.pendingScrollbarTargetRef.current = null;
    },
    scrollToLatestResponse: (owner) => moves.push({ end: true, owner }),
    scheduledTasks: { scheduleTimeout: (fn) => timers.push(fn) },
    ANDROID_SCROLLBAR_SETTLE_DELAY: 120,
  });
  for (const name of [
    "cancelPostedResponseEndIntent",
    "drainScrollbarScrollQueue",
    "handleScrollbarScroll",
    "handleScrollbarDragEnd",
  ]) {
    const code = ts.transpileModule(`(${initializers.get(name)})`, {
      compilerOptions: { target: ts.ScriptTarget.ES2022 },
    }).outputText;
    context[name] = vm.runInContext(code, context);
  }
  return {
    moves,
    timers,
    scroll: context.handleScrollbarScroll,
    finish: context.handleScrollbarDragEnd,
    invalidate: context.invalidateScrollbarScroll,
    gesture,
    pendingLatestJumpRef: context.pendingLatestJumpRef,
    get finished() {
      return finished;
    },
    get restoreInterrupts() {
      return restoreInterrupts;
    },
    get gestureInterrupts() {
      return gestureInterrupts;
    },
    get postedCancellations() {
      return postedCancellations;
    },
    async complete() {
      completions.shift()?.();
      await new Promise((resolve) => setImmediate(resolve));
    },
  };
}

test("トラックタップの小数位置は、離指後も整数レスへ丸めず同じ配置命令で確定する", () => {
  const f = fixture();
  f.finish(10.5);
  assert.equal(f.timers.length, 0, "後から別の座標へ移動するタイマーを作らない");
  assert.equal(f.moves.length, 1);
  assert.equal(f.moves[0].offset, 869);
  assert.equal(f.moves[0].continuous, true, "離指もセル配置と同期するnative移動を使う");
  assert.equal(f.finished, 1);
});

test("つまみを動かして離した時も、直前の小数位置と確定位置が一致する", () => {
  const f = fixture();
  f.scroll(10.5);
  f.finish(10.5);
  assert.equal(f.moves.length, 2);
  assert.equal(f.moves[0].offset, f.moves[1].offset);
  assert.ok(f.moves.every((move) => move.continuous));
  assert.equal(f.finished, 1);
  assert.equal(f.restoreInterrupts, 0);
});

test("初期位置復元が進行中なら、最初のつまみ移動で解除する", () => {
  const f = fixture({ restoring: true });
  f.scroll(10.5);
  f.scroll(10.75);
  f.finish(10.75);
  assert.equal(f.restoreInterrupts, 1);
});

test("つまみは競合中の本文操作だけを終了し、投稿後の末尾要求は取り消す", () => {
  const f = fixture();
  f.gesture.current.active = true;
  f.scroll(10.5);
  f.scroll(10.75);
  f.finish(10.75);
  assert.equal(f.gestureInterrupts, 1);
  assert.equal(f.postedCancellations, 3);
  assert.equal(f.pendingLatestJumpRef.current, false);
});

test("別操作で無効になった非同期の移動完了は、現在の操作を終了させない", async () => {
  const f = fixture({ layoutsAvailable: false });
  f.finish(10.5);
  f.invalidate();
  await f.complete();
  assert.equal(f.finished, 0);
});

test("先頭・末尾のタップは既存の端点到達処理へ渡す", () => {
  const first = fixture();
  first.finish(0);
  assert.ok(first.moves.some((move) => move.start && move.continuous));
  assert.equal(first.finished, 1);
  const last = fixture();
  last.finish(99);
  assert.ok(last.moves.some((move) => move.end && move.owner === "scrollbar"));
  assert.equal(last.finished, 0);
});
