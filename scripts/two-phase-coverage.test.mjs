/** 実hookの配置通知から、仮表示の解除とReact更新数を検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import * as preparation from "../src/functions/thread/virtualizedPreparation.ts";
import * as ranges from "../src/functions/thread/virtualizedRenderRange.ts";
import { loadTypeScriptModule } from "./helpers/loadTypeScriptModule.mjs";

function createHarness() {
  const slots = [],
    effects = [],
    frames = new Map(),
    microtasks = [];
  let cursor = 0,
    sequence = 0,
    updates = 0;
  let coverageBuilds = 0;
  const same = (a, b) => a && b && a.length === b.length && a.every((value, index) => Object.is(value, b[index]));
  const react = {
    useRef(value) {
      const index = cursor++;
      slots[index] ??= { current: value };
      return slots[index];
    },
    useState(value) {
      const index = cursor++;
      slots[index] ??= { value };
      return [
        slots[index].value,
        (next) => {
          slots[index].value = typeof next === "function" ? next(slots[index].value) : next;
          updates++;
        },
      ];
    },
    useCallback(fn, deps) {
      const index = cursor++;
      if (!same(slots[index]?.deps, deps)) slots[index] = { fn, deps };
      return slots[index].fn;
    },
    useLayoutEffect(fn, deps) {
      const index = cursor++;
      if (same(slots[index]?.deps, deps)) return;
      effects.push(() => {
        slots[index]?.cleanup?.();
        slots[index] = { deps, cleanup: fn() };
      });
    },
  };
  const hooks = loadTypeScriptModule(
    new URL("../src/components/thread/usePrioritizedMountRanges.ts", import.meta.url),
    {
      react,
      "@/functions/thread/prioritizedMountRange": {},
      "@/functions/thread/virtualizedRenderRange": ranges,
      "@/functions/thread/virtualizedPreparation": {
        ...preparation,
        collectLaidOutRenderRanges(...args) {
          coverageBuilds++;
          return preparation.collectLaidOutRenderRanges(...args);
        },
      },
    },
    {
      requestAnimationFrame(fn) {
        const id = ++sequence;
        frames.set(id, fn);
        return id;
      },
      cancelAnimationFrame(id) {
        frames.delete(id);
      },
      queueMicrotask(fn) {
        microtasks.push(fn);
      },
    },
  );
  return {
    frames,
    microtasks,
    get updates() {
      return updates;
    },
    get coverageBuilds() {
      return coverageBuilds;
    },
    render(
      requested = [{ start: 0, end: 9 }],
      required = { start: 2, end: 4 },
      model = 1,
      enabled = true,
      getVisibleRange,
      includeLaidOutRanges = true,
      deferCommittedRangeCleanup = false,
    ) {
      cursor = 0;
      // biome-ignore lint/correctness/useHookAtTopLevel: 実hookをテスト用のrender・commit環境で実行する。
      const result = hooks.useTwoPhaseRenderRanges(
        requested,
        required,
        100,
        model,
        enabled,
        getVisibleRange,
        includeLaidOutRanges,
        deferCommittedRangeCleanup,
      );
      for (const effect of effects.splice(0)) effect();
      return result;
    },
    flush() {
      for (const [id, fn] of [...frames]) {
        frames.delete(id);
        fn();
      }
    },
    flushMicrotasks() {
      for (const fn of microtasks.splice(0)) fn();
    },
    unmount() {
      for (const slot of slots) slot?.cleanup?.();
    },
  };
}

test("レス一覧の位置更新でセルの追加・解放がなければ公開用の範囲を再計算しない", () => {
  const h = createHarness();
  const render = (requested) => h.render(requested, { start: 2, end: 4 }, 1, true, undefined, false);
  const result = render([{ start: 0, end: 9 }]);
  for (const index of [5, 2, 4, 3, 9]) result.onLayout(index);
  h.flush();
  const before = h.coverageBuilds;
  const snapshot = result.coverageSource.getSnapshot();
  assert.deepEqual(snapshot, [
    { start: 2, end: 5 },
    { start: 9, end: 9 },
  ]);
  render([{ start: 0, end: 9 }]);
  assert.equal(h.coverageBuilds, before);
  assert.equal(result.coverageSource.getSnapshot(), snapshot);
  render([{ start: 2, end: 6 }]);
  assert.equal(h.coverageBuilds, before + 1);
  assert.deepEqual(result.coverageSource.getSnapshot(), [{ start: 2, end: 5 }]);
});

test("一部の可視セルも次フレームで仮表示を解除し、未配置セルと旧窓は残す", () => {
  const h = createHarness();
  let result = h.render();
  for (const index of [2, 3, 4]) result.onLayout(index);
  result = h.render([{ start: 20, end: 29 }], { start: 22, end: 24 });
  const before = h.updates;
  let notifications = 0;
  const unsubscribe = result.coverageSource.subscribe(() => notifications++);
  result.onLayout(22);
  result.onLayout(23);
  assert.equal(h.frames.size, 1);
  h.flush();
  assert.equal(h.updates, before, "一部配置の公開は親一覧を再描画しない");
  assert.equal(notifications, 1);
  assert.deepEqual(result.coverageSource.getSnapshot(), [
    { start: 2, end: 4 },
    { start: 22, end: 23 },
  ]);
  result = h.render([{ start: 20, end: 29 }], { start: 22, end: 24 });
  assert.deepEqual(result.laidOutRanges, [
    { start: 2, end: 4 },
    { start: 22, end: 23 },
  ]);
  assert.deepEqual(result.mountRanges, [
    { start: 0, end: 9 },
    { start: 20, end: 29 },
  ]);
  result.onLayout(24);
  assert.equal(h.updates, before + 1, "旧窓の解放だけ親一覧を更新する");
  result = h.render([{ start: 20, end: 29 }], { start: 22, end: 24 });
  assert.deepEqual(result.mountRanges, [{ start: 20, end: 29 }]);
  unsubscribe();
  const afterUnsubscribe = notifications;
  result.onLayout(25);
  h.flush();
  assert.equal(notifications, afterUnsubscribe);
});

test("実配置帯の照会は公開RAFを待たず、穴と旧モデルを先読み済みにしない", () => {
  const h = createHarness();
  const result = h.render();
  for (const index of [2, 3, 4]) result.onLayout(index);
  result.onLayout(5);
  assert.deepEqual(result.coverageSource.getLaidOutRange({ start: 2, end: 5 }, 1), { start: 2, end: 5 });
  assert.equal(result.coverageSource.getLaidOutRange({ start: 2, end: 6 }, 1), null);
  assert.equal(result.coverageSource.getLaidOutRange({ start: 2, end: 5 }, 2), null);
});

test("連続移動中は仮表示をすぐ解除し、旧窓の取り外しは次の描画にまとめる", () => {
  const h = createHarness();
  let result = h.render();
  for (const index of [2, 3, 4]) result.onLayout(index);

  const destination = [{ start: 20, end: 29 }];
  const required = { start: 22, end: 24 };
  result = h.render(destination, required, 1, true, undefined, false, true);
  assert.deepEqual(result.mountRanges, [{ start: 0, end: 9 }, ...destination]);
  const before = h.updates;
  for (const index of [22, 23, 24]) result.onLayout(index);
  assert.equal(h.updates, before);
  assert.deepEqual(result.coverageSource.getSnapshot(), [{ start: 2, end: 4 }, required]);

  result = h.render(destination, required);
  assert.deepEqual(result.mountRanges, destination);
  assert.deepEqual(result.coverageSource.getSnapshot(), [required]);
});

test("移動後に画面へ入ったセルはJS処理末尾にまとめて公開し、親一覧を更新しない", () => {
  const h = createHarness();
  let visible = { start: 2, end: 4 };
  const result = h.render(undefined, undefined, 1, true, () => visible);
  for (const index of [2, 3, 4]) result.onLayout(index);
  h.flushMicrotasks();
  const before = h.updates;
  visible = { start: 5, end: 8 };
  result.onLayout(5);
  result.onLayout(6);
  assert.equal(h.frames.size, 0);
  assert.equal(h.microtasks.length, 1);
  assert.deepEqual(result.coverageSource.getSnapshot(), [{ start: 2, end: 4 }]);
  h.flushMicrotasks();
  assert.deepEqual(result.coverageSource.getSnapshot(), [{ start: 2, end: 6 }]);
  assert.equal(h.updates, before);
  result.onLayout(9);
  assert.equal(h.frames.size, 1, "画面外の配置公開は引き続きRAFへ集約する");
});

test("画面内配置の公開予約はモデル変更・無効化・unmount後に実行しない", () => {
  for (const action of ["model", "disable", "unmount"]) {
    const h = createHarness();
    const result = h.render(undefined, undefined, 1, true, () => ({ start: 2, end: 4 }));
    result.onLayout(2);
    assert.equal(h.microtasks.length, 1);
    if (action === "unmount") h.unmount();
    else h.render(undefined, undefined, action === "model" ? 2 : 1, action !== "disable");
    const snapshot = result.coverageSource.getSnapshot();
    h.flushMicrotasks();
    assert.equal(result.coverageSource.getSnapshot(), snapshot);
  }
});

test("可視範囲完成後の先読み配置を一括反映し、小移動先の仮表示判定を古いまま残さない", () => {
  const h = createHarness();
  let result = h.render();
  for (const index of [2, 3, 4]) result.onLayout(index);
  assert.equal(h.frames.size, 0, "完成通知は即時更新し予約を取り消す");
  result = h.render();
  const before = h.updates;
  let notifications = 0;
  result.coverageSource.subscribe(() => notifications++);
  for (const index of [5, 6, 7, 7]) result.onLayout(index);
  assert.equal(h.frames.size, 1);
  h.flush();
  assert.equal(h.updates, before);
  assert.equal(notifications, 1);
  assert.deepEqual(result.coverageSource.getSnapshot(), [{ start: 2, end: 7 }]);
  result = h.render();
  assert.deepEqual(result.laidOutRanges, [{ start: 2, end: 7 }]);
  result = h.render([{ start: 0, end: 9 }], { start: 4, end: 6 });
  assert.equal(
    ranges.isVirtualizedRangeLaidOut(
      { start: 4, end: 6 },
      new Set(
        result.laidOutRanges.flatMap(({ start, end }) => Array.from({ length: end - start + 1 }, (_, i) => start + i)),
      ),
    ),
    true,
  );
});

test("要求窓が既に配置済みならcommitの記録だけで余分な再描画を発生させない", () => {
  const h = createHarness();
  const result = h.render();
  for (let index = 0; index < 10; index++) result.onLayout(index);
  h.flush();
  h.render();
  const before = h.updates;
  h.render([{ start: 1, end: 8 }]);
  assert.equal(h.updates, before);
});

test("モデル切替・無効化・unmount時には配置公開の予約を破棄する", () => {
  for (const action of ["model", "disable", "unmount"]) {
    const h = createHarness();
    const result = h.render();
    result.onLayout(2);
    assert.equal(h.frames.size, 1);
    if (action === "unmount") h.unmount();
    else h.render(undefined, undefined, action === "model" ? 2 : 1, action !== "disable");
    assert.equal(h.frames.size, 0);
    const before = h.updates;
    result.onLayout(99);
    if (action === "unmount") result.onLayout(3);
    h.flush();
    assert.equal(h.updates, before);
    if (action === "model") assert.deepEqual(h.render(undefined, undefined, 2).laidOutRanges, []);
  }
});

test("解除範囲のsnapshotは同じ配置通知で変わらず、縮小・モデル切替で旧セルを除く", () => {
  const h = createHarness();
  let result = h.render();
  for (const index of [2, 3, 4]) result.onLayout(index);
  const source = result.coverageSource;
  const ready = source.getSnapshot();
  result.onLayout(3);
  h.flush();
  assert.equal(source.getSnapshot(), ready);
  result = h.render([{ start: 3, end: 4 }], { start: 3, end: 4 });
  assert.equal(result.coverageSource, source);
  assert.deepEqual(source.getSnapshot(), [{ start: 3, end: 4 }]);
  const oldLayout = result.onLayout;
  h.render(undefined, undefined, 2);
  oldLayout(2);
  h.flush();
  assert.deepEqual(source.getSnapshot(), [], "新モデルの配置通知まで解除しない");
});
