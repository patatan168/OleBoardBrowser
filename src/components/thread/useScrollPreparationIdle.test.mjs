import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

/** 本番hookをfake clockで動かし、命令中断・再開・unmount時の先読み予約を検証する。 */
function fixture() {
  let state;
  let effectIndex = 0;
  const effects = [];
  let ref;
  let callback;
  let now = 0;
  const timers = new Map();
  const module = { exports: {} };
  const hooks = {
    useState(initial) {
      state ??= initial;
      return [
        state,
        (value) => {
          state = value;
        },
      ];
    },
    useRef(initial) {
      ref ??= { current: initial };
      return ref;
    },
    useCallback(fn) {
      callback ??= fn;
      return callback;
    },
    useEffect(effect, dependencies) {
      const index = effectIndex++;
      const previous = effects[index];
      if (previous?.dependencies.every((value, offset) => value === dependencies[offset])) return;
      previous?.cleanup?.();
      effects[index] = { dependencies, cleanup: effect() };
    },
  };
  const source = readFileSync(new URL("./useScrollPreparationIdle.ts", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  vm.runInNewContext(outputText, {
    exports: module.exports,
    require: (name) => {
      assert.equal(name, "react");
      return hooks;
    },
    performance: { now: () => now },
    setTimeout: (run, delay) => {
      const id = Symbol();
      timers.set(id, { run, due: now + delay });
      return id;
    },
    clearTimeout: (id) => timers.delete(id),
  });
  const renderHook = module.exports.useScrollPreparationIdle;
  return {
    render(...args) {
      effectIndex = 0;
      return renderHook(...args);
    },
    timers,
    unmount() {
      for (const { cleanup } of effects) cleanup?.();
    },
    advance(ms) {
      now += ms;
      for (const [id, timer] of timers) {
        if (timer.due > now) continue;
        timers.delete(id);
        timer.run();
      }
    },
  };
}

test("新しい命令のrenderから先読みを保留し、最後の命令が120ms止まった後に再開する", () => {
  const f = fixture();
  assert.equal(f.render(0, false), false);
  assert.equal(f.render(1, true), true);
  const [timer] = f.timers.keys();
  f.advance(100);
  assert.equal(f.render(2, true), true);
  assert.deepEqual([...f.timers.keys()], [timer]);
  f.advance(119);
  assert.equal(f.render(2, true), true);
  f.advance(1);
  assert.equal(f.render(2, true), false);
  assert.equal(f.render(3, true), true);
});

test("通常フリック・非対応経路への移譲では待ちを外し、残ったtimerも破棄する", () => {
  const f = fixture();
  f.render(0, false);
  assert.equal(f.render(1, true), true);
  assert.equal(f.render(1, false), false);
  assert.equal(f.timers.size, 0);
});

test("一覧破棄後に先読みのstate更新を予約し続けない", () => {
  const f = fixture();
  f.render(0, false);
  f.render(1, true);
  f.unmount();
  assert.equal(f.timers.size, 0);
});
