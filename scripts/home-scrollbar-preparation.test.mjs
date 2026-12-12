/** 実フックを実行し、未配置への移動禁止・古い指位置の失効・高さ確定を検証する。 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import * as boards from "../src/functions/board/boardVirtualizedList.ts";

const source = readFileSync(new URL("../src/components/home/usePreparedHomeScrollbar.ts", import.meta.url), "utf8");
function setup(atomic = false, directScrollWhenSettled = false) {
  const commits = [],
    cleanups = [],
    commands = [],
    moves = [],
    listeners = new Set();
  const requests = [];
  let coverage = [{ start: 0, end: atomic ? 49 : 19 }],
    uncommitted = false,
    now = 100,
    releases = 0,
    cancellations = 0;
  const react = {
    useRef: (current) => ({ current }),
    useCallback: (fn) => fn,
    useLayoutEffect(fn) {
      commits.push(fn);
      fn();
    },
    useEffect(fn) {
      const cleanup = fn();
      if (cleanup) cleanups.push(cleanup);
    },
  };
  const shared = (initial) => {
    let value = initial;
    return {
      get: () => value,
      set: (next) => {
        value = next;
      },
    };
  };
  const modules = {
    react,
    "react-native-reanimated": { useSharedValue: shared, scrollTo: (_ref, _x, y) => moves.push(y) },
    "react-native-worklets": {
      scheduleOnRN: (fn, ...args) => fn(...args),
      scheduleOnUI: (fn, ...args) => commands.push(() => fn(...args)),
    },
    "@/functions/board/boardVirtualizedList": boards,
    "@/functions/thread/threadLayoutTrace": { isThreadLayoutTraceEnabled: () => false, traceThreadLayout: () => {} },
  };
  const output = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const exports = {};
  vm.runInNewContext(output, {
    exports,
    require: (name) => modules[name] ?? {},
    performance: { now: () => now },
    requestAnimationFrame: (callback) => commands.push(callback),
  });
  const runtime = {
    current: {
      layout: boards.createBoardVirtualizedLayout(
        Array.from({ length: 4000 }, (_, i) => String(i)),
        new Map(),
        () => 50,
      ),
      viewportHeight: 1000,
      renderModelId: 1,
    },
  };
  const stages = [];
  const actualOffset = shared(0);
  const options = {
    atomicScroll: atomic,
    directScrollWhenSettled,
    nativeScrollOffset: actualOffset,
    stageOffset: (offset) => stages.push(offset),
    cancelStage: () => cancellations++,
    liveLayoutRef: runtime,
    correctionDebtRef: { current: 0 },
    physicalScrollOffsetRef: { current: 0 },
    updateScrollOffsetRef: { current: () => {} },
    measurementBatchRef: { current: { hasPending: () => uncommitted } },
    coverageSource: {
      getSnapshot: () => coverage,
      subscribe(fn) {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
    },
    scrollRef: {},
    onReleased: () => releases++,
    onRequested: (sequence) => requests.push(sequence),
    busyRef: { current: false },
    originRangeRef: { current: null },
  };
  const runHook = exports.usePreparedHomeScrollbar;
  const hook = runHook(options);
  return {
    hook,
    stages,
    options,
    runtime,
    actualOffset,
    moves,
    commands,
    requests,
    request(offset, ended = false) {
      now += 20;
      hook.requestScroll(offset, true, ended);
    },
    publish(next) {
      coverage = next;
      for (const fn of listeners) fn();
    },
    commit() {
      for (const fn of commits) fn();
    },
    flush() {
      while (commands.length) commands.shift()();
    },
    pending(value) {
      uncommitted = value;
    },
    cleanup() {
      for (const fn of cleanups) fn();
    },
    get releases() {
      return releases;
    },
    get cancellations() {
      return cancellations;
    },
  };
}

test("補正が確定したAndroidは配置通知後にUIで直接移動し、同じ行の再commitを要求しない", () => {
  const t = setup(true, true);
  t.request(150000);
  t.publish([{ start: 3000, end: 3019 }]);
  t.flush();
  assert.deepEqual(t.moves, [150000]);
  assert.deepEqual(t.stages, []);
  t.request(160000, true);
  t.publish([{ start: 3200, end: 3219 }]);
  t.actualOffset.set(160000);
  t.flush();
  assert.deepEqual(t.moves, [150000, 160000]);
  assert.equal(t.releases, 1);
  assert.equal(t.options.busyRef.current, false);
});

test("補正が残る間と旧native命令の適用前は直接移動せず、実到達後だけ再開する", () => {
  const t = setup(true, true);
  t.options.correctionDebtRef.current = 30;
  t.request(150000);
  t.publish([{ start: 3000, end: 3019 }]);
  t.flush();
  assert.deepEqual(t.stages, [150000]);
  t.options.correctionDebtRef.current = 0;
  t.request(160000);
  t.publish([{ start: 3200, end: 3219 }]);
  t.flush();
  assert.deepEqual(t.moves, []);
  assert.deepEqual(t.stages, [150000, 160000]);
  t.actualOffset.set(160000);
  t.hook.acknowledgeNativeScroll(160000);
  t.request(170000, true);
  t.publish([{ start: 3400, end: 3419 }]);
  t.actualOffset.set(170000);
  t.flush();
  assert.deepEqual(t.moves, [170000]);
  assert.equal(t.releases, 1);
});

test("途中の到達通知で終了要求を失わず、配置窓が閉じた後に同じ位置の終了を確認する", () => {
  const t = setup(true, true);
  t.request(150000);
  t.publish([{ start: 3000, end: 3019 }]);
  t.actualOffset.set(150000);
  t.flush();
  t.hook.acknowledgeNativeScroll(150000);
  assert.equal(t.releases, 0);
  t.request(150000, true);
  t.flush();
  assert.equal(t.releases, 1);
});

test("指が先へ進んでも中間命令の実到達を受理し、後続の確定位置へ直接移動する", () => {
  const t = setup(true, true);
  t.options.correctionDebtRef.current = 30;
  t.request(150000);
  t.publish([{ start: 3000, end: 3019 }]);
  t.request(160000, true);
  t.flush();
  assert.deepEqual(t.stages, [150000]);
  t.actualOffset.set(150000);
  t.hook.acknowledgeNativeScroll(150000);
  assert.equal(t.releases, 0);
  t.options.correctionDebtRef.current = 0;
  t.publish([{ start: 3200, end: 3219 }]);
  t.actualOffset.set(160000);
  t.flush();
  assert.deepEqual(t.moves, [160000]);
  assert.deepEqual(t.stages, [150000]);
  assert.equal(t.releases, 1);
});

test("必要な可視行すべての配置と高さ確定を待ち、1要求のUI命令を重複しない", () => {
  const t = setup();
  t.request(150000, true);
  assert.equal(t.commands.length, 0);
  assert.equal(t.options.busyRef.current, true);
  t.publish([{ start: 3000, end: 3018 }]);
  assert.equal(t.commands.length, 0);
  t.pending(true);
  t.publish([{ start: 3000, end: 3019 }]);
  assert.equal(t.commands.length, 0);
  t.pending(false);
  t.commit();
  t.commit();
  assert.equal(t.commands.length, 1);
  t.flush();
  assert.deepEqual(t.moves, [150000]);
  assert.equal(t.releases, 1);
  assert.equal(t.options.busyRef.current, false);
  assert.equal(t.options.originRangeRef.current, null);
});

test("同方向の指位置は1件へ集約し、配置済み位置から最新要求へ補正して進む", () => {
  const t = setup();
  t.options.correctionDebtRef.current = 30;
  t.request(150000);
  t.publish([{ start: 3000, end: 3019 }]);
  assert.equal(t.commands.length, 1);
  t.request(160000, true);
  t.flush();
  assert.deepEqual(t.moves, [149970]);
  t.publish([{ start: 3200, end: 3219 }]);
  t.flush();
  assert.deepEqual(t.moves, [149970, 159970]);
  assert.equal(t.releases, 1);
});

test("並び変更・画面破棄の後に届く配置通知では旧要求を移動しない", () => {
  const t = setup();
  t.request(150000, true);
  t.runtime.current.renderModelId = 2;
  t.commit();
  t.publish([{ start: 3000, end: 3019 }]);
  t.flush();
  assert.deepEqual(t.moves, []);
  t.request(160000, true);
  t.cleanup();
  t.publish([{ start: 3200, end: 3219 }]);
  t.flush();
  assert.deepEqual(t.moves, []);
  assert.equal(t.options.busyRef.current, false);
});

test("逆方向へ戻した時は作りかけの遠い位置へ進まず、現在の表示から最終位置へ戻す", () => {
  const t = setup();
  t.request(150000);
  t.publish([
    { start: 0, end: 19 },
    { start: 3000, end: 3019 },
  ]);
  t.request(0, true);
  t.flush();
  assert.deepEqual(t.moves, [0]);
  assert.equal(t.releases, 1);
});

test("準備中の1000回の指位置更新で行を1000回作り直さず、最新の終了位置を使う", () => {
  const t = setup();
  t.request(150000);
  for (let i = 0; i < 1000; i++) t.request(150000 + i, i === 999);
  assert.equal(t.requests.length, 1);
  t.publish([{ start: 3000, end: 3039 }]);
  t.flush();
  assert.deepEqual(t.moves, [150000, 150999]);
  assert.equal(t.requests.length, 2);
  assert.equal(t.releases, 1);
});

test("未配置のバー要求を本文操作で取り消すと、その後の配置通知では移動しない", () => {
  const t = setup();
  t.request(150000, true);
  t.hook.cancelPreparation();
  t.publish([{ start: 3000, end: 3019 }]);
  t.flush();
  assert.deepEqual(t.moves, []);
  assert.equal(t.options.busyRef.current, false);
});

test("対応Androidは移動先の配置と高さを確認し、配置付き命令の発行後は実移動だけ確認する", () => {
  const t = setup(true);
  t.pending(true);
  t.request(150000, true);
  t.publish([{ start: 3000, end: 3009 }]);
  t.flush();
  assert.deepEqual(t.stages, []);
  t.pending(false);
  t.publish([{ start: 3000, end: 3019 }]);
  t.flush();
  assert.deepEqual(t.moves, [], "UIへの先行した命令スクロールを出さない");
  assert.deepEqual(t.stages, [150000]);
  assert.equal(t.releases, 0);
  t.hook.acknowledgeNativeScroll(149000);
  assert.equal(t.releases, 0);
  t.hook.acknowledgeNativeScroll(150000);
  assert.equal(t.releases, 1);
});

test("対応Androidは前のscroll完了を待たず次の本文を準備し、終了位置の到達で解放する", () => {
  const t = setup(true);
  t.request(150000);
  t.publish([{ start: 3000, end: 3019 }]);
  t.flush();
  t.request(160000);
  t.publish([{ start: 3200, end: 3219 }]);
  t.flush();
  t.request(120000, true);
  t.publish([{ start: 2400, end: 2419 }]);
  t.flush();
  assert.deepEqual(t.stages, [150000, 160000, 120000]);
  t.hook.acknowledgeNativeScroll(160000);
  assert.equal(t.releases, 0, "古い到達通知で終了しない");
  t.hook.acknowledgeNativeScroll(120000);
  assert.equal(t.releases, 1);
});

test("文字の準備待ち命令も本文操作とモデル変更で取り消し、後からの到達通知で再開しない", () => {
  for (const changeModel of [false, true]) {
    const t = setup(true);
    t.request(150000);
    t.publish([{ start: 3000, end: 3019 }]);
    t.flush();
    assert.deepEqual(t.stages, [150000]);
    if (changeModel) {
      t.runtime.current.renderModelId++;
      t.commit();
    } else t.hook.cancelPreparation();
    t.flush();
    assert.equal(t.cancellations, 1);
    assert.equal(t.options.busyRef.current, false);
    assert.equal(t.releases, 1);
    t.hook.acknowledgeNativeScroll(150000);
    assert.equal(t.releases, 1, "取消後の古い通知を操作完了として再処理しない");
  }
});

test("1000回の指位置を最新の準備先へまとめ、最初の移動通知がなくても次の命令を出す", () => {
  const t = setup(true);
  t.request(150000);
  for (let index = 0; index < 1000; index++) t.request(150000 + index, index === 999);
  assert.equal(t.requests.length, 1);
  t.publish([{ start: 3000, end: 3039 }]);
  t.flush();
  assert.deepEqual(t.stages, [150000, 150999]);
  assert.equal(t.requests.length, 2);
  assert.equal(t.releases, 0);
  t.hook.acknowledgeNativeScroll(150999);
  assert.equal(t.releases, 1);
});

test("準備中に逆方向へ戻しても、捨てた準備窓から最新の終了位置へ進み続ける", () => {
  const t = setup(true);
  t.request(150000);
  t.publish([
    { start: 0, end: 19 },
    { start: 3000, end: 3019 },
  ]);
  t.request(0, true);
  t.flush();
  assert.deepEqual(t.stages, [0]);
  assert.equal(t.releases, 1);
  assert.equal(t.options.busyRef.current, false);
});

test("同じ物理位置へのcommitはscrollイベントが発生しなくても完了する", () => {
  const t = setup(true);
  t.request(0, true);
  t.flush();
  assert.deepEqual(t.stages, [0]);
  t.commit();
  t.flush();
  assert.equal(t.releases, 1);
});

test("先頭への明示移動は残った補正を引かず、準備した論理位置と物理位置を一致させる", () => {
  const t = setup(true);
  t.options.correctionDebtRef.current = 900;
  t.options.physicalScrollOffsetRef.current = 50000;
  t.request(0, true);
  t.flush();
  assert.deepEqual(t.stages, [0]);
  t.commit();
  t.flush();
  assert.equal(t.releases, 1);
  const far = setup(true);
  far.options.correctionDebtRef.current = 900;
  far.request(150000, true);
  far.publish([{ start: 2970, end: 3049 }]);
  far.flush();
  assert.deepEqual(far.stages, [150000], "旧補正による149100へは移動しない");
});
