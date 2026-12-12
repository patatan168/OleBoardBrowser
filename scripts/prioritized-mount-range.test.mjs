/** 可視セル優先でも保持済みセル・境界・停止後の先読みを欠落させない。 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import * as preparation from "../src/functions/thread/virtualizedPreparation.ts";
import * as rangeFunctions from "../src/functions/thread/virtualizedRenderRange.ts";

const source = await readFile(new URL("../src/functions/thread/prioritizedMountRange.ts", import.meta.url), "utf8");
const context = { exports: {}, require: () => rangeFunctions };
vm.runInNewContext(
  ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText,
  context,
);
const { getResponseScrollMountRange, getTallResponseMountRange, prioritizeMountRanges } = context.exports;

test("画面より高いレスの両隣を、約1画面か各3件まで確保する", () => {
  const heights = [100, 100, 100, 710, 1720, 120, 200, 100, 400, 1500, 200];
  assert.deepEqual({ ...getTallResponseMountRange({ start: 4, end: 4 }, heights, 700) }, { start: 3, end: 7 });
  assert.deepEqual({ ...getTallResponseMountRange({ start: 4, end: 5 }, heights, 700) }, { start: 3, end: 8 });
  assert.deepEqual({ ...getTallResponseMountRange({ start: 8, end: 9 }, heights, 700) }, { start: 5, end: 10 });
  assert.deepEqual({ ...getTallResponseMountRange({ start: 0, end: 0 }, [1000], 700) }, { start: 0, end: 0 });
  const visible = { start: 0, end: 2 };
  assert.equal(getTallResponseMountRange(visible, heights, 700), visible);
});

test("本文フリックは反転に備えて可視帯の両側を最大8件まで配置する", () => {
  const visible = { start: 10, end: 14 };
  assert.deepEqual(
    { ...getResponseScrollMountRange(visible, (offset) => Math.floor(offset / 40), 400, 200) },
    { start: 2, end: 22 },
  );
  assert.deepEqual(
    { ...getResponseScrollMountRange(visible, (offset) => Math.floor(offset / 40), 400, 240) },
    { start: 2, end: 22 },
  );
  assert.deepEqual(
    { ...getResponseScrollMountRange({ start: 0, end: 4 }, (offset) => Math.min(6, Math.floor(offset / 40)), 0, 200) },
    { start: 0, end: 6 },
  );
});

test("先読みは短文で必要高を早く満たし、重い本文では生成コスト上限を守る", () => {
  const desired = [{ start: 0, end: 40 }];
  const visible = { start: 0, end: 1 };
  const mounted = [visible];
  const budget = {
    height: 500,
    cost: 8,
    getHeight: () => 40,
    getCost: () => 0.5,
  };
  assert.deepEqual(prioritizeMountRanges(desired, mounted, visible, 41, 16, Infinity, 1, budget), [
    { start: 0, end: 14 },
  ]);
  assert.deepEqual(
    prioritizeMountRanges(desired, mounted, visible, 41, 16, Infinity, 1, {
      ...budget,
      getHeight: () => 1_000,
      getCost: () => 8,
    }),
    [{ start: 0, end: 2 }],
  );
  let ranges = mounted;
  for (let i = 0; i < 50; i++) {
    ranges = prioritizeMountRanges(desired, ranges, visible, 41, 16, Infinity, 1, {
      ...budget,
      getCost: () => 100,
    });
  }
  assert.deepEqual(ranges, desired, "予算を超える1件も進め、永久待機させない");
});

test("コスト予算でも未生成の可視セルと反転先の近傍を先に追加する", () => {
  const budget = { height: 500, cost: 2, getHeight: () => 100, getCost: () => 1 };
  assert.deepEqual(
    prioritizeMountRanges(
      [{ start: 0, end: 30 }],
      [{ start: 10, end: 11 }],
      { start: 10, end: 14 },
      31,
      16,
      2,
      -1,
      budget,
    ),
    [{ start: 10, end: 13 }],
  );
  assert.deepEqual(
    prioritizeMountRanges(
      [{ start: 0, end: 30 }],
      [{ start: 10, end: 14 }],
      { start: 10, end: 14 },
      31,
      16,
      Infinity,
      -1,
      budget,
    ),
    [{ start: 8, end: 14 }],
  );
});

test("先読み8件は進行方向へ割り当て、反転時には反対側を優先する", () => {
  const desired = [{ start: 100, end: 195 }];
  const visible = { start: 140, end: 145 };
  for (const direction of [-1, 1]) {
    let ranges = prioritizeMountRanges(desired, [], visible, 200);
    ranges = prioritizeMountRanges(desired, ranges, visible, 200, 8, Infinity, direction);
    assert.deepEqual(ranges, [direction > 0 ? { start: 140, end: 153 } : { start: 132, end: 145 }]);
    ranges = prioritizeMountRanges(desired, ranges, visible, 200, 8, Infinity, -direction);
    assert.deepEqual(ranges, [{ start: 132, end: 153 }]);
    for (let i = 0; i < 12; i++) {
      ranges = prioritizeMountRanges(desired, ranges, visible, 200, 8, Infinity, direction);
    }
    assert.deepEqual(ranges, desired, "後方の先読みも最終的には生成する");
  }
});

test("方向優先でも未生成の可視レスを先読みより先に追加する", () => {
  assert.deepEqual(prioritizeMountRanges([{ start: 100, end: 195 }], [], { start: 140, end: 145 }, 200, 6, 2, 1), [
    { start: 140, end: 147 },
  ]);
});

test("遠いジャンプで新規生成するのはまず可視セル、既存の保持セルは残す", () => {
  assert.deepEqual(
    prioritizeMountRanges(
      [
        { start: 2, end: 4 },
        { start: 100, end: 195 },
      ],
      [{ start: 2, end: 4 }],
      { start: 140, end: 145 },
      200,
    ),
    [
      { start: 2, end: 4 },
      { start: 140, end: 145 },
    ],
  );
});
test("重い可視レスは最初の少数だけを最終形でmountし、次commitへ残りを送る", () => {
  const desired = [
    { start: 2, end: 4 },
    { start: 100, end: 195 },
  ];
  const mounted = [{ start: 2, end: 4 }];
  const visible = { start: 140, end: 145 };
  assert.deepEqual(prioritizeMountRanges(desired, mounted, visible, 200, 0, 2), [
    { start: 2, end: 4 },
    { start: 140, end: 141 },
  ]);
  assert.deepEqual(prioritizeMountRanges(desired, [...mounted, { start: 140, end: 141 }], visible, 200, 8, 2), [
    { start: 2, end: 4 },
    { start: 138, end: 147 },
  ]);
});
test("先読みだけを予算分ずつ追加し、有限回で元の保持量へ到達する", () => {
  const desired = [{ start: 100, end: 195 }];
  const visible = { start: 140, end: 145 };
  let ranges = prioritizeMountRanges(desired, [], visible, 200);
  const next = prioritizeMountRanges(desired, ranges, visible, 200, 8);
  assert.deepEqual(next, [{ start: 136, end: 149 }]);
  for (let i = 0; i < 12; i++) ranges = prioritizeMountRanges(desired, ranges, visible, 200, 8);
  assert.deepEqual(ranges, desired);
});
test("反転先の可視セルは即時追加し、範囲外の古い予約は復活させない", () => {
  assert.deepEqual(
    prioritizeMountRanges([{ start: 0, end: 20 }], [{ start: 100, end: 195 }], { start: 3, end: 7 }, 200),
    [{ start: 3, end: 7 }],
  );
  assert.deepEqual(prioritizeMountRanges([], [{ start: 1, end: 4 }], { start: 1, end: 4 }, 0), []);
});

test("可視帯と保持帯が重なるつまみ移動では、離れた窓の間を追加しない", () => {
  assert.deepEqual(
    prioritizeMountRanges(
      [
        { start: 4, end: 20 },
        { start: 80, end: 108 },
      ],
      [
        { start: 2, end: 9 },
        { start: 9, end: 16 },
        { start: 60, end: 82 },
      ],
      { start: 94, end: 109 },
      100,
    ),
    [
      { start: 4, end: 16 },
      { start: 80, end: 82 },
      { start: 94, end: 99 },
    ],
  );
});

test("通常フリックの即時先読みと予約の追従・モデル切替・破棄を管理する", async () => {
  const hookSource = await readFile(
    new URL("../src/components/thread/usePrioritizedMountRanges.ts", import.meta.url),
    "utf8",
  );
  const slots = [],
    layouts = [],
    effects = [],
    frames = new Map();
  let transitionCount = 0;
  let cursor = 0,
    sequence = 0;
  const react = {
    startTransition(fn) {
      transitionCount++;
      fn();
    },
    useRef(value) {
      const index = cursor++;
      slots[index] ??= { current: value };
      return slots[index];
    },
    useState(initial) {
      const index = cursor++;
      slots[index] ??= { value: initial };
      return [
        slots[index].value,
        (value) => {
          slots[index].value = typeof value === "function" ? value(slots[index].value) : value;
        },
      ];
    },
    useLayoutEffect(fn) {
      layouts.push(fn);
    },
    useEffect(fn, deps) {
      const index = cursor++;
      const previous = slots[index];
      if (previous?.deps?.length === deps?.length && deps?.every((value, i) => Object.is(value, previous.deps[i])))
        return;
      effects.push(() => {
        previous?.cleanup?.();
        slots[index] = { deps, cleanup: fn() };
      });
    },
  };
  const hookContext = {
    exports: {},
    require: (name) =>
      name === "react" ? react : name.includes("virtualizedPreparation") ? preparation : { prioritizeMountRanges },
    requestAnimationFrame: (fn) => {
      const id = ++sequence;
      frames.set(id, fn);
      return id;
    },
    cancelAnimationFrame: (id) => frames.delete(id),
  };
  vm.runInNewContext(
    ts.transpileModule(hookSource, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
    hookContext,
  );
  const render = (
    model,
    enabled,
    visible = { start: 10, end: 12 },
    direction = 0,
    budget,
    immediateRange,
    urgent = false,
  ) => {
    cursor = 0;
    const result = hookContext.exports.usePrioritizedMountRanges(
      [{ start: 0, end: 30 }],
      visible,
      31,
      model,
      enabled,
      Infinity,
      direction,
      budget,
      immediateRange,
      urgent,
    );
    for (const fn of layouts.splice(0)) fn();
    for (const fn of effects.splice(0)) fn();
    return result;
  };
  const first = 1;
  assert.deepEqual(render(first, true), [{ start: 10, end: 12 }]);
  const [id, frame] = [...frames][0];
  frames.delete(id);
  frame();
  assert.deepEqual(render(first, true), [{ start: 6, end: 16 }]);
  const reservedFrame = [...frames.keys()][0];
  render(first, true, { start: 11, end: 13 }, 1);
  render(first, true, { start: 12, end: 14 }, 1);
  assert.deepEqual([...frames.keys()], [reservedFrame], "連続スクロールで先読み予約を取り消さない");
  const latestFrame = frames.get(reservedFrame);
  frames.delete(reservedFrame);
  latestFrame();
  assert.deepEqual(
    render(first, true, { start: 12, end: 14 }, 1),
    [{ start: 6, end: 24 }],
    "最新の方向と範囲へ追加する",
  );
  assert.deepEqual(render(2, true), [{ start: 10, end: 12 }]);
  assert.equal(frames.size, 1, "旧モデルの予約を残さない");
  assert.deepEqual(render(3, false), [{ start: 0, end: 30 }]);
  assert.equal(frames.size, 0, "全範囲復帰後は追加描画を予約しない");
  const shortBudget = { height: 500, cost: 8, getHeight: () => 40, getCost: () => 0.5 };
  const heavyBudget = { ...shortBudget, getHeight: () => 1_000, getCost: () => 8 };
  render(4, true, undefined, 1, shortBudget);
  const budgetFrameId = [...frames.keys()][0];
  render(4, true, undefined, 1, heavyBudget);
  const budgetFrame = frames.get(budgetFrameId);
  frames.delete(budgetFrameId);
  budgetFrame();
  assert.deepEqual(
    render(4, true, undefined, 1, heavyBudget),
    [{ start: 10, end: 13 }],
    "予約後の最新モデル・高さ・生成コストを使う",
  );
  assert.deepEqual(
    render(5, true, { start: 10, end: 12 }, 1, shortBudget, { start: 10, end: 20 }),
    [{ start: 10, end: 20 }],
    "通常フリックの進行先は低優先度の予約を待たず配置を始める",
  );
  assert.deepEqual(
    render(5, true, { start: 15, end: 17 }, 1, shortBudget, { start: 15, end: 25 }),
    [{ start: 10, end: 25 }],
    "フレーム予約が未実行でも進行先へ追従する",
  );
  assert.deepEqual(
    render(5, true, { start: 10, end: 12 }, -1, shortBudget, { start: 0, end: 12 }),
    [{ start: 0, end: 25 }],
    "反転先も古い方向の先読み予約を待たない",
  );
  assert.deepEqual(
    render(6, true, { start: 10, end: 12 }, -1, heavyBudget, { start: 0, end: 12 }),
    [{ start: 9, end: 12 }],
    "重いレスの通常優先度追加も生成コスト予算を守る",
  );
  assert.deepEqual(
    render(7, true, { start: 10, end: 12 }, 1, shortBudget),
    [{ start: 10, end: 12 }],
    "ジャンプなど即時先読みを指定しない経路は可視セルだけを生成する",
  );
  render(8, true, undefined, 1, heavyBudget, undefined, true);
  const beforeUrgent = transitionCount;
  const [urgentId, urgentFrame] = [...frames][0];
  frames.delete(urgentId);
  urgentFrame();
  assert.equal(transitionCount, beforeUrgent, "実配置不足の補充は低優先度更新へ送らない");
  assert.deepEqual(render(8, true, undefined, 1, heavyBudget, undefined, true), [{ start: 10, end: 13 }]);
  render(8, true, undefined, 1, heavyBudget, undefined, false);
  const [normalId, normalFrame] = [...frames][0];
  frames.delete(normalId);
  normalFrame();
  assert.equal(transitionCount, beforeUrgent + 1, "実配置の不足が解消した後は低優先度の追加へ戻す");
  for (const slot of slots) slot.cleanup?.();
  assert.equal(frames.size, 0, "unmount時には先読み予約を破棄する");
});

test("配置前には仮表示を消さず、再マウントとモデル変更では古い配置通知を無効にする", async () => {
  const hookSource = await readFile(
    new URL("../src/components/thread/usePrioritizedMountRanges.ts", import.meta.url),
    "utf8",
  );
  let readyRef;
  const layouts = [];
  const react = {
    useRef(value) {
      readyRef ??= { current: value };
      return readyRef;
    },
    useState: () => [0, () => {}],
    useCallback: (fn) => fn,
    useLayoutEffect: (fn) => layouts.push(fn),
  };
  const context = { exports: {}, require: (name) => (name === "react" ? react : rangeFunctions) };
  vm.runInNewContext(
    ts.transpileModule(hookSource, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
    context,
  );
  const render = (ranges, modelId = 1, enabled = true) => {
    const result = context.exports.useLaidOutRenderRanges(ranges, modelId, enabled);
    for (const fn of layouts.splice(0)) fn();
    return result;
  };
  const ranges = [{ start: 0, end: 2 }];
  let result = render(ranges);
  assert.deepEqual(result.laidOutRanges, []);
  result.onLayout(1);
  result = render(ranges);
  assert.deepEqual(result.laidOutRanges, [{ start: 1, end: 1 }]);
  const previousRangeLayout = result.onLayout;
  render([{ start: 5, end: 6 }]);
  previousRangeLayout(2);
  assert.equal(readyRef.current.indices.has(2), false, "保持範囲から外れたセルの遅延通知を採用しない");
  result = render(ranges);
  assert.deepEqual(result.laidOutRanges, [], "同じindexでも再マウントは新しい配置を待つ");
  const oldLayout = result.onLayout;
  result = render(ranges, 2);
  oldLayout(1);
  assert.deepEqual(render(ranges, 2).laidOutRanges, [], "前モデルの遅延イベントを採用しない");
  assert.deepEqual(render(ranges, 2, false).laidOutRanges, ranges, "通常フリックの仮表示制御は変更しない");
  assert.deepEqual(render(ranges, 2, true).laidOutRanges, ranges, "モデル切替中に実表示したセルを再び仮表示へ戻さない");
});

test("新しい可視範囲の配置完了までは直前commitを保持し、完了後だけ旧範囲を外す", () => {
  const previous = [{ start: 0, end: 4 }];
  const requested = [{ start: 20, end: 24 }];
  assert.deepEqual(rangeFunctions.retainCommittedRangesUntilReady(previous, requested, false, 30), [
    { start: 0, end: 4 },
    { start: 20, end: 24 },
  ]);
  assert.deepEqual(rangeFunctions.retainCommittedRangesUntilReady(previous, requested, true, 30), requested);
});

test("必要範囲は全indexの配置通知が揃った場合だけreadyになる", () => {
  const required = { start: 20, end: 22 };
  assert.equal(rangeFunctions.isVirtualizedRangeLaidOut(required, new Set([20, 22])), false);
  assert.equal(rangeFunctions.isVirtualizedRangeLaidOut(required, new Set([20, 21, 22])), true);
  assert.equal(rangeFunctions.isVirtualizedRangeLaidOut({ start: 0, end: -1 }, new Set()), true);
});

test("二段階描画窓は新可視範囲の最後のonLayoutまで旧commitをmountし続ける", async () => {
  const hookSource = await readFile(
    new URL("../src/components/thread/usePrioritizedMountRanges.ts", import.meta.url),
    "utf8",
  );
  const slots = [],
    layouts = [];
  let cursor = 0;
  const react = {
    useRef(value) {
      const index = cursor++;
      slots[index] ??= { current: value };
      return slots[index];
    },
    useState(initial) {
      const index = cursor++;
      slots[index] ??= { value: initial };
      return [slots[index].value, (value) => (slots[index].value = value)];
    },
    useCallback: (fn) => fn,
    useLayoutEffect: (fn) => layouts.push(fn),
    useEffect: () => {},
  };
  const context = {
    exports: {},
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    require: (name) =>
      name === "react"
        ? react
        : name.includes("prioritizedMountRange")
          ? { prioritizeMountRanges }
          : name.includes("virtualizedPreparation")
            ? preparation
            : rangeFunctions,
  };
  vm.runInNewContext(
    ts.transpileModule(hookSource, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
    context,
  );
  const render = (requested, required) => {
    cursor = 0;
    const result = context.exports.useTwoPhaseRenderRanges(requested, required, 30, "model", true);
    for (const fn of layouts.splice(0)) fn();
    return result;
  };
  let result = render([{ start: 0, end: 4 }], { start: 1, end: 2 });
  result.onLayout(1);
  result.onLayout(2);
  result = render([{ start: 0, end: 4 }], { start: 1, end: 2 });
  assert.deepEqual(result.mountRanges, [{ start: 0, end: 4 }]);

  result = render([{ start: 20, end: 24 }], { start: 21, end: 22 });
  assert.deepEqual(result.mountRanges, [
    { start: 0, end: 4 },
    { start: 20, end: 24 },
  ]);
  result.onLayout(21);
  result = render([{ start: 20, end: 24 }], { start: 21, end: 22 });
  assert.deepEqual(result.mountRanges, [
    { start: 0, end: 4 },
    { start: 20, end: 24 },
  ]);
  result.onLayout(22);
  result = render([{ start: 20, end: 24 }], { start: 21, end: 22 });
  assert.deepEqual(result.mountRanges, [{ start: 20, end: 24 }]);
});
