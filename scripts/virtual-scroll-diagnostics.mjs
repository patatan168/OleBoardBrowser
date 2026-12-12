/** 実際の範囲計算とmount・配置hookを使い、先読み量と予約待ちを再現する。端末の描画時間は測らない。 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { loadTypeScriptModule } from "./helpers/loadTypeScriptModule.mjs";

const projectRoot = new URL("../", import.meta.url);
const ranges = loadTypeScriptModule(new URL("src/functions/thread/virtualizedRenderRange.ts", projectRoot));
const mounting = loadTypeScriptModule(new URL("src/functions/thread/prioritizedMountRange.ts", projectRoot), {
  "./virtualizedRenderRange": ranges,
});
const boards = loadTypeScriptModule(new URL("src/functions/board/boardVirtualizedList.ts", projectRoot));
const preparation = loadTypeScriptModule(new URL("src/functions/thread/virtualizedPreparation.ts", projectRoot));
const hookPath = "src/components/thread/usePrioritizedMountRanges.ts";
const baselineRef = process.argv[2] ?? "94d3640";
const currentSource = readFileSync(new URL(hookPath, projectRoot), "utf8");
const baselineSource = execFileSync("git", ["show", `${baselineRef}:${hookPath}`], {
  cwd: projectRoot,
  encoding: "utf8",
});

/** RAFと低優先度更新を別々に進め、予約未実行の状態を観測する。 */
function createHarness(source, hookName) {
  const slots = [],
    layouts = [],
    effects = [],
    frames = new Map(),
    transitions = [],
    microtasks = [];
  let cursor = 0,
    sequence = 0,
    updates = 0;
  const same = (a, b) => a && b && a.length === b.length && a.every((value, index) => Object.is(value, b[index]));
  const react = {
    startTransition(run) {
      transitions.push(run);
    },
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
      registerEffect(layouts, fn, deps);
    },
    useEffect(fn, deps) {
      registerEffect(effects, fn, deps);
    },
  };
  function registerEffect(queue, fn, deps) {
    const index = cursor++;
    if (same(slots[index]?.deps, deps)) return;
    queue.push(() => {
      slots[index]?.cleanup?.();
      slots[index] = { deps, cleanup: fn() };
    });
  }
  const dependencies = {
    react,
    "@/functions/thread/prioritizedMountRange": mounting,
    "@/functions/thread/virtualizedRenderRange": ranges,
    "@/functions/thread/virtualizedPreparation": preparation,
  };
  const context = {
    exports: {},
    require(name) {
      assert.ok(name in dependencies, name);
      return dependencies[name];
    },
    requestAnimationFrame(run) {
      const id = ++sequence;
      frames.set(id, run);
      return id;
    },
    cancelAnimationFrame(id) {
      frames.delete(id);
    },
    queueMicrotask(run) {
      microtasks.push(run);
    },
  };
  vm.runInNewContext(
    ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
    context,
  );
  return {
    get updates() {
      return updates;
    },
    get pendingFrames() {
      return frames.size;
    },
    get pendingTransitions() {
      return transitions.length;
    },
    get pendingMicrotasks() {
      return microtasks.length;
    },
    render(...args) {
      cursor = 0;
      const result = context.exports[hookName](...args);
      for (const run of layouts.splice(0)) run();
      for (const run of effects.splice(0)) run();
      return result;
    },
    frame() {
      for (const [id, run] of [...frames]) {
        frames.delete(id);
        run();
      }
    },
    transition() {
      for (const run of transitions.splice(0)) run();
    },
    microtask() {
      for (const run of microtasks.splice(0)) run();
    },
    dispose() {
      for (const slot of slots) slot?.cleanup?.();
    },
  };
}

const count = (windows) => windows.reduce((sum, { start, end }) => sum + end - start + 1, 0);
const inclusive = ({ start, end }) => ({ start, end: end - 1 });
const contains = (windows, required) =>
  windows.some(({ start, end }) => start <= required.start && end >= required.end);

/** 板・スレッド一覧の現行呼び出し条件で、即時生成範囲と予算の関係を確認する。 */
function inspectHome(label, estimateHeight, source, bounded) {
  const itemCount = 1_000,
    viewport = 800,
    offset = 5_000,
    velocity = 12;
  const layout = boards.createBoardVirtualizedLayout(
    Array.from({ length: itemCount }, (_, index) => String(index)),
    new Map(),
    estimateHeight,
  );
  const adaptive = ranges.getAdaptiveVirtualizedDrawDistance(420, viewport, velocity);
  const desired = inclusive(boards.getBoardVirtualizedRange(layout, offset, viewport, adaptive));
  const visible = inclusive(boards.getBoardVirtualizedRange(layout, offset, viewport, 0));
  const ahead = boards.getBoardPriorityAheadDistance(viewport, adaptive.after);
  const priority = inclusive(boards.getBoardDirectionalPriorityRange(layout, offset, viewport, 1, ahead));
  const budget = { height: viewport, cost: 8, getHeight: (index) => layout.heights[index], getCost: () => 0.5 };
  const h = createHarness(source, "usePrioritizedMountRanges");
  const previousDesired = inclusive(boards.getBoardVirtualizedRange(layout, offset - 400, viewport, 420));
  const previousVisible = inclusive(boards.getBoardVirtualizedRange(layout, offset - 400, viewport, 0));
  const previousMounted = h.render([previousDesired], previousVisible, itemCount, 1, true, Infinity, 0, budget);
  const near = inclusive(boards.getBoardDirectionalPriorityRange(layout, offset, viewport, 1, viewport));
  const mounted = h.render(
    [desired],
    bounded ? visible : priority,
    itemCount,
    1,
    true,
    Infinity,
    1,
    budget,
    bounded ? near : undefined,
    bounded,
  );
  assert.ok(contains(mounted, visible), "可視行は予約を待たない");
  const synchronousCost = count(mounted) * 0.5;
  const existingIndices = new Set(
    previousMounted.flatMap(({ start, end }) => Array.from({ length: end - start + 1 }, (_, index) => start + index)),
  );
  const newlySelectedIndices = mounted
    .flatMap(({ start, end }) => Array.from({ length: end - start + 1 }, (_, index) => start + index))
    .filter((index) => !existingIndices.has(index));
  const newlySelected = newlySelectedIndices.length;
  const newPrefetchCost =
    newlySelectedIndices.filter((index) => index < visible.start || index > visible.end).length * 0.5;
  if (bounded) assert.ok(newPrefetchCost <= budget.cost, "新規先読みだけに予算を適用し、可視行の生成は待たせない");
  else assert.ok(newlySelected * 0.5 > budget.cost, "旧経路の即時生成に追加予算が効かない");
  const summary = {
    label,
    version: bounded ? "候補実装" : baselineRef,
    assumedVelocityPxPerMs: velocity,
    viewportPx: viewport,
    visibleItems: count([visible]),
    immediateMountItems: count(mounted),
    immediateEstimatedCost: synchronousCost,
    newlySelectedItems: newlySelected,
    newlySelectedEstimatedCost: newlySelected * 0.5,
    newPrefetchCost,
    deferredCostBudget: budget.cost,
  };
  h.dispose();
  return summary;
}

/** 通常フリックで低優先度更新が未実行でも、近傍セルを先に準備できるか比較する。 */
function inspectResponses(label, source, immediate) {
  const itemCount = 1_000,
    viewport = 800,
    height = 100;
  const indexAtOffset = (offset) => Math.min(itemCount - 1, Math.floor(offset / height));
  const h = createHarness(source, "usePrioritizedMountRanges");
  const budget = { height: viewport, cost: 8, getHeight: () => height, getCost: () => 1 };
  function render(offset) {
    const adaptive = ranges.getAdaptiveVirtualizedDrawDistance(420, viewport, 12);
    const desired = ranges.calculateVirtualizedRenderRange({
      beforeItemLimit: 56,
      drawDistance: 420,
      drawDistanceBefore: adaptive.before,
      drawDistanceAfter: adaptive.after,
      indexAtOffset,
      itemCount,
      logicalOffset: offset,
      maxRenderedItems: 96,
      viewportHeight: viewport,
    }).rendered;
    const required = { start: indexAtOffset(offset), end: indexAtOffset(offset + viewport) };
    const near = ranges.getDirectionalVirtualizedPriorityRange({
      direction: 1,
      indexAtOffset,
      itemCount,
      logicalOffset: offset,
      requestedAheadDistance: viewport,
      viewportHeight: viewport,
    });
    return h.render(
      [desired],
      required,
      itemCount,
      1,
      true,
      Infinity,
      1,
      budget,
      immediate ? near : undefined,
      immediate,
    );
  }
  const first = render(5_000);
  h.frame();
  assert.equal(h.pendingTransitions, immediate ? 0 : 1);
  // 別の可視更新が先に入る状況を作り、先読みtransitionを意図的に実行しない。
  const next = render(5_400);
  const future = { start: 63, end: 63 };
  assert.equal(contains(next, future), immediate, "前方セルは追加優先度によって準備状態が異なる");
  const summary = {
    label,
    firstImmediateMountItems: count(first),
    afterMovementMountItems: count(next),
    forwardItemSelectedBeforeTransition: contains(next, future),
    pendingTransitions: h.pendingTransitions,
  };
  // 待たせた更新を解放した後は旧予約を復活させず、停止時の先読みを完成させる。
  h.transition();
  for (let frame = 0; frame < 32; frame++) {
    render(5_400);
    h.frame();
    h.transition();
  }
  render(5_400);
  assert.equal(h.pendingFrames, 0);
  h.dispose();
  return summary;
}

/** native配置通知後、親を再描画せず解除範囲を公開するまでの待ちを確認する。 */
function inspectCoverage(source, visiblePriority) {
  const h = createHarness(source, "useTwoPhaseRenderRanges");
  let visible = { start: 2, end: 4 };
  const getVisible = () => visible;
  let result = h.render(
    [{ start: 0, end: 9 }],
    { start: 2, end: 4 },
    100,
    1,
    true,
    visiblePriority ? getVisible : undefined,
  );
  for (const index of [2, 3, 4]) result.onLayout(index);
  h.microtask();
  result = h.render(
    [{ start: 0, end: 9 }],
    { start: 2, end: 4 },
    100,
    1,
    true,
    visiblePriority ? getVisible : undefined,
  );
  const before = h.updates;
  visible = { start: 5, end: 8 };
  result.onLayout(5);
  const readyImmediately = contains(result.coverageSource.getSnapshot(), { start: 5, end: 5 });
  assert.equal(readyImmediately, false);
  assert.equal(h.pendingFrames, visiblePriority ? 0 : 1);
  assert.equal(h.pendingMicrotasks, visiblePriority ? 1 : 0);
  if (visiblePriority) h.microtask();
  else h.frame();
  assert.ok(contains(result.coverageSource.getSnapshot(), { start: 5, end: 5 }));
  assert.equal(h.updates, before, "解除通知は親一覧の再描画を増やさない");
  const summary = {
    version: visiblePriority ? "候補実装" : baselineRef,
    publishedDuringCallback: readyImmediately,
    rafsUntilPublication: visiblePriority ? 0 : 1,
    microtasksUntilPublication: visiblePriority ? 1 : 0,
    parentUpdates: 0,
  };
  h.dispose();
  return summary;
}

/** 要求窓に余裕があっても実配置が遅れている状態を、両一覧の更新判定へ渡す。 */
function inspectWindowReserve() {
  const viewport = 800,
    velocity = 12;
  const adaptive = ranges.getAdaptiveVirtualizedDrawDistance(420, viewport, velocity);
  const reserve = boards.getBoardVirtualizedWindowMinimumReserve(420, viewport, adaptive.after);
  const boardLayout = boards.createBoardVirtualizedLayout(
    Array.from({ length: 200 }, (_, index) => String(index)),
    new Map(),
    () => 50,
  );
  const boardRequested = boards.getBoardVirtualizedRange(boardLayout, 1_000, viewport, adaptive);
  const boardNext = boards.getBoardVirtualizedRange(boardLayout, 1_200, viewport, adaptive);
  const boardWindow = boards.resolveBoardVirtualizedWindowRange({
    currentRange: boardRequested,
    direction: 1,
    layout: boardLayout,
    minimumReserve: reserve,
    nextRange: boardNext,
    scrollOffset: 1_200,
    viewportHeight: viewport,
  });
  assert.deepEqual(boardWindow, boardRequested);
  // 直前の可視帯だけ配置済みで、先読みのnative配置は遅れているケース。
  const boardLaidOutEnd = 1_000 + viewport;
  assert.ok(boardLaidOutEnd < 1_200 + viewport);

  const indexAtOffset = (offset) => Math.min(199, Math.floor(offset / 100));
  const responseRangeAt = (offset) =>
    ranges.calculateVirtualizedRenderRange({
      beforeItemLimit: 56,
      drawDistance: 420,
      drawDistanceBefore: adaptive.before,
      drawDistanceAfter: adaptive.after,
      indexAtOffset,
      itemCount: 200,
      logicalOffset: offset,
      maxRenderedItems: 96,
      viewportHeight: viewport,
    }).rendered;
  const responseRequested = responseRangeAt(5_000);
  const responseWindow = ranges.resolveVirtualizedWindowRange({
    currentRange: responseRequested,
    direction: 1,
    getItemStartOffset: (index) => index * 100,
    getItemEndOffset: (index) => (index + 1) * 100,
    itemCount: 200,
    logicalOffset: 5_400,
    minimumReserve: reserve,
    nextRange: responseRangeAt(5_400),
    viewportHeight: viewport,
  });
  assert.deepEqual(responseWindow, responseRequested);
  const responseLaidOutEnd = 5_900;
  assert.ok(responseLaidOutEnd < 5_400 + viewport);
  const needsHomePreparation = preparation.needsVirtualizedPreparation({
    laidOutRange: { start: 20, end: 35 },
    direction: 1,
    logicalOffset: 1200,
    viewportHeight: viewport,
    minimumReserve: reserve,
    itemCount: 200,
    getItemStartOffset: (index) => index * 50,
    getItemEndOffset: (index) => (index + 1) * 50,
  });
  const needsResponsePreparation = preparation.needsVirtualizedPreparation({
    laidOutRange: { start: 50, end: 58 },
    direction: 1,
    logicalOffset: 5400,
    viewportHeight: viewport,
    minimumReserve: reserve,
    itemCount: 200,
    getItemStartOffset: (index) => index * 100,
    getItemEndOffset: (index) => (index + 1) * 100,
  });
  assert.equal(needsHomePreparation, true);
  assert.equal(needsResponsePreparation, true);
  return {
    assumedState: "先読みの配置が遅れ、直前の可視帯だけが配置済み",
    homeKeepsRequestedWindow: true,
    responsesKeepRequestedWindow: true,
    homeRequestsPreparation: needsHomePreparation,
    responsesRequestPreparation: needsResponsePreparation,
    homeViewportPastLaidOutPx: 1_200 + viewport - boardLaidOutEnd,
    responseViewportPastLaidOutPx: 5_400 + viewport - responseLaidOutEnd,
    note: "窓の維持と補充の要求を分け、不足は実配置帯から検出する。実配置の遅れは入力した仮定であり、端末での発生証明ではない。",
  };
}

console.log(
  JSON.stringify(
    {
      limitation:
        "PC上の実関数・hook検証。Reactのスケジューラー、Text生成、Fabric、GPU、実機の仮表示率を測定した結果ではない。",
      home: [
        inspectHome("板一覧", (index) => (index % 12 === 0 ? 34 : 52), baselineSource, false),
        inspectHome("板一覧", (index) => (index % 12 === 0 ? 34 : 52), currentSource, true),
        inspectHome("スレッド一覧", (index) => (index % 3 === 0 ? 82 : 62), baselineSource, false),
        inspectHome("スレッド一覧", (index) => (index % 3 === 0 ? 82 : 62), currentSource, true),
      ],
      responses: [
        inspectResponses(baselineRef, baselineSource, false),
        inspectResponses("通常フリック先読み候補", currentSource, true),
      ],
      coverage: [inspectCoverage(baselineSource, false), inspectCoverage(currentSource, true)],
      windowReserve: inspectWindowReserve(),
    },
    null,
    2,
  ),
);
