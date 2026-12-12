/** 初回マスク中の先読み延期と、可視帯変更・解除後の補充をhook本体で検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import * as preparation from "../../functions/thread/virtualizedPreparation.ts";
import * as ranges from "../../functions/thread/virtualizedRenderRange.ts";

function fixture() {
  const slots = [];
  let cursor = 0;
  let effects = [];
  const frames = new Map();
  let nextFrame = 0;
  function memoEffect(run, deps) {
    const index = cursor++;
    const previous = slots[index];
    if (!deps || !previous || deps.some((value, i) => value !== previous.deps[i])) {
      effects.push(() => {
        previous?.cleanup?.();
        slots[index] = { deps, cleanup: run() };
      });
    }
  }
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
        (update) => {
          slots[index].value = typeof update === "function" ? update(slots[index].value) : update;
        },
      ];
    },
    useEffect: memoEffect,
    useLayoutEffect: memoEffect,
    useCallback: (run) => run,
    startTransition: (run) => run(),
  };
  const mount = loadTypeScriptModule(new URL("../../functions/thread/prioritizedMountRange.ts", import.meta.url), {
    "./virtualizedRenderRange": ranges,
  });
  const { usePrioritizedMountRanges: runMountHook } = loadTypeScriptModule(
    new URL("./usePrioritizedMountRanges.ts", import.meta.url),
    {
      react,
      "@/functions/thread/prioritizedMountRange": mount,
      "@/functions/thread/virtualizedRenderRange": ranges,
      "@/functions/thread/virtualizedPreparation": preparation,
    },
    {
      requestAnimationFrame(run) {
        frames.set(++nextFrame, run);
        return nextFrame;
      },
      cancelAnimationFrame(id) {
        frames.delete(id);
      },
    },
  );
  return {
    render(deferExpansion, visible = { start: 10, end: 12 }, modelId = 1, initialVisibleCount = Infinity) {
      cursor = 0;
      const result = runMountHook(
        [{ start: 0, end: 30 }],
        visible,
        31,
        modelId,
        true,
        initialVisibleCount,
        0,
        undefined,
        undefined,
        false,
        deferExpansion,
      );
      const pending = effects;
      effects = [];
      for (const run of pending) run();
      return JSON.parse(JSON.stringify(result));
    },
    frame() {
      const pending = [...frames.values()];
      frames.clear();
      for (const run of pending) run();
    },
    get scheduledFrames() {
      return frames.size;
    },
  };
}

test("初回の可視レスをすべて生成し、マスク中は画面外の先読みを予約しない", () => {
  const f = fixture();
  assert.deepEqual(f.render(true), [{ start: 10, end: 12 }]);
  assert.equal(f.scheduledFrames, 0);
  f.frame();
  assert.deepEqual(f.render(true), [{ start: 10, end: 12 }]);
});

test("マスク中の実測で可視帯が移動しても、新しく必要なレスを即座に生成する", () => {
  const f = fixture();
  f.render(true);
  assert.deepEqual(f.render(true, { start: 9, end: 13 }), [{ start: 9, end: 13 }]);
  assert.equal(f.scheduledFrames, 0);
});

test("初期位置のジャンプでも可視件数を制限せず、先読み延期による完了待ちの循環を防ぐ", () => {
  const f = fixture();
  assert.deepEqual(f.render(true, { start: 20, end: 25 }, 1, 2), [{ start: 20, end: 25 }]);
  assert.equal(f.scheduledFrames, 0);
});

test("解除後はフレームごとの先読みを再開し、可視セルを保持して全範囲を埋める", () => {
  const f = fixture();
  f.render(true);
  f.render(false);
  assert.equal(f.scheduledFrames, 1);
  for (let i = 0; i < 8; i++) {
    f.frame();
    f.render(false);
  }
  assert.deepEqual(f.render(false), [{ start: 0, end: 30 }]);
});

test("先読み予約中に別モデルの初期表示へ切り替えると、旧予約を破棄する", () => {
  const f = fixture();
  f.render(false);
  assert.equal(f.scheduledFrames, 1);
  assert.deepEqual(f.render(true, { start: 20, end: 22 }, 2), [{ start: 20, end: 22 }]);
  assert.equal(f.scheduledFrames, 0);
});
