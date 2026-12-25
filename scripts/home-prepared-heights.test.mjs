/** 非同期計測の世代破棄・操作中の保留・終了時の反映を実フックで検証する。 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

function setup() {
  const slots = [],
    jobs = [],
    applied = [];
  let cursor = 0,
    busy = false;
  const react = {
    useRef: (value) => (slots[cursor++] ??= { current: value }),
    useState(value) {
      const slot = cursor++;
      slots[slot] ??= { value };
      return [
        slots[slot].value,
        (next) => {
          slots[slot].value = next;
        },
      ];
    },
    useCallback(fn, deps) {
      const slot = cursor++;
      slots[slot] ??= { fn, deps };
      return slots[slot].fn;
    },
    useMemo(fn, deps) {
      const slot = cursor++;
      const previous = slots[slot];
      if (previous?.deps.every((value, index) => Object.is(value, deps[index]))) return previous.value;
      const value = fn();
      slots[slot] = { deps, value };
      return value;
    },
    useLayoutEffect(fn) {
      cursor++;
      fn();
    },
    useEffect(fn, deps) {
      const slot = cursor++;
      const previous = slots[slot];
      if (previous?.deps.every((v, i) => v === deps[i])) return;
      previous?.cleanup?.();
      slots[slot] = { deps, cleanup: fn() };
    },
  };
  const exports = {};
  const source = readFileSync(new URL("../src/components/home/usePreparedHomeHeights.ts", import.meta.url), "utf8");
  vm.runInNewContext(
    ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } })
      .outputText,
    {
      exports,
      require: (name) => (name === "react" ? react : { traceThreadLayout() {} }),
      performance: { now: () => 100 },
    },
  );
  const options = {
    items: [{ key: "a" }],
    modelId: 1,
    width: 371,
    fontScale: 1,
    ready: true,
    prepare: (width) => new Promise((resolve, reject) => jobs.push({ width, resolve, reject })),
    onPrepared: (heights) => {
      if (busy) return false;
      applied.push(heights);
      return true;
    },
  };
  const render = () => {
    cursor = 0;
    return exports.usePreparedHomeHeights(options);
  };
  return {
    options,
    jobs,
    applied,
    render,
    busy: (value) => {
      busy = value;
    },
    cleanup() {
      for (const slot of slots) slot?.cleanup?.();
    },
  };
}

test("計測は確定幅で一度だけ行い、結果が来るまでは既存推定を維持する", async () => {
  const t = setup();
  t.options.ready = false;
  assert.equal(t.render().heights, null);
  assert.equal(t.jobs.length, 0);
  t.options.ready = true;
  t.render();
  t.render();
  assert.equal(t.jobs.length, 1);
  t.jobs[0].resolve(new Map([["a", 81.52]]));
  await Promise.resolve();
  assert.equal(t.render().heights.get("a"), 81.52);
  assert.equal(t.applied.length, 1);
  t.render();
  assert.equal(t.jobs.length, 1);
});

test("幅・並び・文字倍率を変えた旧結果と破棄後の通知を反映しない", async () => {
  for (const change of [
    (t) => {
      t.options.width = 300;
    },
    (t) => {
      t.options.items = [{ key: "b" }];
      t.options.modelId++;
    },
    (t) => {
      t.options.fontScale = 1.5;
    },
  ]) {
    const t = setup();
    t.render();
    change(t);
    t.render();
    t.jobs[0].resolve(new Map([["a", 90]]));
    await Promise.resolve();
    assert.equal(t.applied.length, 0);
    assert.equal(t.render().heights, null);
    t.cleanup();
    t.jobs[1].resolve(new Map([["b", 100]]));
    await Promise.resolve();
    assert.equal(t.applied.length, 0);
  }
});

test("スレッドの一覧更新中は同じ題名の準備済み行高を保持する", async () => {
  const t = setup();
  t.options.items = [
    { key: "a", title: "同じ題名" },
    { key: "b", title: "旧題名" },
  ];
  t.options.getHeightIdentity = (item) => item.title;
  t.render();
  t.jobs[0].resolve(
    new Map([
      ["a", 60],
      ["b", 90],
    ]),
  );
  await Promise.resolve();

  t.options.items = [
    { key: "new", title: "新しいスレッド" },
    { key: "a", title: "同じ題名" },
    { key: "b", title: "変更された題名" },
  ];
  t.options.modelId++;
  const reused = t.render().heights;
  assert.equal(reused.size, 1);
  assert.equal(reused.get("a"), 60);
  assert.equal(t.render().heights, reused);

  t.options.fontScale = 1.2;
  assert.equal(t.render().heights, null);
  t.options.fontScale = 1;
  t.options.width = 360;
  assert.equal(t.render().heights, null);
});

test("レス数と表示順だけの変更では全タイトルを再計測せず、改題時は計測する", async () => {
  const t = setup();
  t.options.getHeightIdentity = (item) => item.title;
  const a = { key: "a", title: "先頭", responseCount: 5 };
  const b = { key: "b", title: "次", responseCount: 6 };
  t.options.items = [a, b];
  t.render();
  t.jobs[0].resolve(
    new Map([
      ["a", 60],
      ["b", 80],
    ]),
  );
  await Promise.resolve();
  t.render();
  t.options.items = [b, { ...a, responseCount: 10 }];
  t.options.modelId++;
  assert.equal(t.render().heights.get("a"), 60);
  assert.equal(t.jobs.length, 1);
  t.options.items = [b, { ...a, title: "別の題名" }];
  assert.equal(t.render().heights.has("a"), false);
  assert.equal(t.jobs.length, 2);
});

test("操作中の計測完了では高さを切り替えず、終了後に保存済み結果を1回だけ反映する", async () => {
  const t = setup();
  t.busy(true);
  let hook = t.render();
  t.jobs[0].resolve(new Map([["a", 100]]));
  await Promise.resolve();
  hook = t.render();
  assert.equal(hook.heights, null);
  assert.equal(t.applied.length, 0);
  t.busy(false);
  hook.flush();
  assert.equal(t.render().heights.get("a"), 100);
  assert.equal(t.applied.length, 1);
  hook.flush();
  assert.equal(t.applied.length, 1);
  assert.equal(t.jobs.length, 1);
});

test("非対応・計測失敗は高さを置換せず、後から旧結果が反映されない", async () => {
  for (const fail of [false, true]) {
    const t = setup();
    t.render();
    if (fail) t.jobs[0].reject(new Error("measurement failed"));
    else t.jobs[0].resolve(null);
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(t.render().heights, null);
    assert.equal(t.applied.length, 0);
  }
});
