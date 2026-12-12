/** 初回表示が速い場合のスピナー省略と、待機中・画面破棄時の動作を確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

/** 初回マスクのマウント・時間経過・解除を、実際のコンポーネントへ順に渡す。 */
function fixture(small = false) {
  let state;
  let cleanup;
  let effect;
  let now = 0;
  const timers = new Map();
  const events = [];
  const api = loadProjectModule(
    new URL(small ? "../common/DeferredActivityIndicator.tsx" : "./InitialThreadLoadingIndicator.tsx", import.meta.url),
    {
      react: {
        useState(initial) {
          state ??= initial;
          return [
            state,
            (value) => {
              state = value;
            },
          ];
        },
        useEffect(run) {
          effect ??= run;
        },
      },
      "react-native": { ActivityIndicator: "spinner" },
      "@/functions/thread/threadLayoutTrace": { traceThreadLayout: (name) => events.push(name) },
      "react/jsx-runtime": { jsx: (type, props) => (typeof type === "function" ? type(props) : { type, props }) },
    },
    {
      setTimeout(run, delay) {
        const id = {};
        timers.set(id, { run, at: now + delay });
        return id;
      },
      clearTimeout(id) {
        timers.delete(id);
      },
    },
  );
  const render = small ? api.DeferredActivityIndicator : api.InitialThreadLoadingIndicator;
  const props = small ? { size: "small" } : { color: "blue" };
  const first = render(props);
  cleanup = effect();
  return {
    first,
    events,
    render: () => render(props),
    unmount: () => cleanup(),
    get pending() {
      return timers.size;
    },
    advance(milliseconds) {
      now += milliseconds;
      for (const [id, timer] of timers) {
        if (timer.at <= now) {
          timers.delete(id);
          timer.run();
        }
      }
    },
  };
}

test("すぐ準備できた可視レスは、スピナーを一度も表示せず初回マスクを解除する", () => {
  const f = fixture();
  assert.equal(f.first, null);
  f.advance(200);
  assert.equal(f.render(), null);
  f.unmount();
  f.advance(1000);
  assert.equal(f.pending, 0);
  assert.equal(f.render(), null);
});

test("準備が長引く場合はスピナーを表示し、色と大きさを維持する", () => {
  const f = fixture();
  f.advance(500);
  const element = f.render();
  assert.equal(element.type, "spinner");
  assert.equal(element.props.color, "blue");
  assert.equal(element.props.size, "large");
  element.props.onLayout();
  assert.deepEqual(f.events, ["initial-spinner-layout"]);
  f.unmount();
});

test("アーカイブ用の小さいスピナーも250msまで生成せず、既定の色と大きさを引き継ぐ", () => {
  const f = fixture(true);
  assert.equal(f.first, null);
  f.advance(249);
  assert.equal(f.render(), null);
  f.advance(1);
  const element = f.render();
  assert.equal(element.type, "spinner");
  assert.equal(element.props.size, "small");
  assert.equal(element.props.color, undefined);
  assert.deepEqual(f.events, []);
  f.unmount();
});

test("画面破棄時は表示予約を取り消し、次のスレへ待機状態を引き継がない", () => {
  const previous = fixture();
  previous.advance(120);
  previous.unmount();
  assert.equal(previous.pending, 0);
  const next = fixture();
  previous.advance(1000);
  assert.equal(next.first, null);
  next.advance(100);
  assert.equal(next.render(), null);
  next.unmount();
});
