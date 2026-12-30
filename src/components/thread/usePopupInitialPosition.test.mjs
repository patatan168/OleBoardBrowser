/** 配置通知とネイティブ座標の到着順が前後しても、初期位置の確定までは公開しない。 */
import assert from "node:assert/strict";
import test from "node:test";
import { componentFixture } from "../../../scripts/helpers/componentFixture.mjs";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

function Host({ usePopupInitialPosition, ref, position, onTimeout }) {
  return usePopupInitialPosition(ref, true, () => position, onTimeout);
}

function fixture(onTimeout = () => {}) {
  const timers = new Map();
  const f = componentFixture(),
    frames = new Map(),
    calls = [];
  let seq = 0,
    pending = null;
  const { usePopupInitialPosition } = loadProjectModule(
    new URL("./usePopupInitialPosition.ts", import.meta.url),
    {
      react: { ...f.react, useLayoutEffect: f.react.useEffect },
      "react-native": { Platform: { OS: "android" }, PixelRatio: { get: () => 2 } },
    },
    {
      setTimeout: (fn, ms) => {
        timers.set(++seq, { fn, ms });
        return seq;
      },
      clearTimeout: (id) => timers.delete(id),
      requestAnimationFrame: (fn) => {
        frames.set(++seq, fn);
        return seq;
      },
      cancelAnimationFrame: (id) => frames.delete(id),
    },
  );
  const position = { offset: 400, contentHeight: 600, viewportHeight: 200 };
  const ref = {
    current: {
      getNativeScrollRef: () => ({ measureInWindow: (cb) => cb(0, 40, 300, 200) }),
      getInnerViewRef: () => ({
        measureInWindow: (cb) => {
          pending = cb;
        },
      }),
      scrollTo: ({ y }) => calls.push(y),
    },
  };
  const render = () => f.render(Host, { usePopupInitialPosition, ref, position, onTimeout });
  const tick = (time) => {
    const queue = [...frames.values()];
    frames.clear();
    for (const run of queue) run(time);
    return pending;
  };
  return { render, tick, calls, position, frames, timers, unmount: () => f.render(() => null) };
}
test("移動命令が丸められ、さらに上の行が伸びた場合も実際に末尾が揃うまで公開しない", () => {
  const { render, tick, calls, position, frames, timers } = fixture();
  assert.equal(render(), false);
  tick(0)(0, -160, 300, 600);
  assert.deepEqual(calls, [400]);
  tick(16)(0, -360, 300, 600);
  position.offset = 500;
  position.contentHeight = 700;
  tick(32)(0, -360, 300, 600);
  assert.equal(render(), false);
  tick(96)(0, -360, 300, 700);
  assert.deepEqual(calls, [400, 500]);
  tick(112)(0, -460, 300, 700);
  assert.equal(render(), false);
  tick(128)(0, -460, 300, 700);
  assert.equal(render(), true);
  assert.equal(frames.size, 0);
  assert.equal(timers.size, 0);
});
test("遅延した旧計測を無視し、閉じた後には再移動しない", () => {
  const { render, tick, calls, frames, unmount } = fixture();
  render();
  const late = tick(0);
  const current = tick(300);
  late(0, 0, 300, 600);
  unmount();
  current(0, 0, 300, 600);
  assert.deepEqual(calls, []);
  assert.equal(frames.size, 0);
});

test("計測が返らない場合も1秒で停止し、遅れて返った座標は適用しない", () => {
  let failures = 0;
  const { render, tick, timers, frames, calls } = fixture(() => failures++);
  render();
  const late = tick(0);
  render();
  const [timer] = timers.values();
  assert.equal(timer.ms, 1000);
  timer.fn();
  late(0, 40, 300, 600);
  assert.equal(failures, 1);
  assert.equal(timers.size, 0);
  assert.equal(frames.size, 0);
  assert.deepEqual(calls, []);
  assert.equal(render(), false);
});

test("フレームが届かず閉じた場合も再試行を予約しない", () => {
  const { render, timers, frames, unmount } = fixture(() => assert.fail());
  render();
  const [timer] = timers.values();
  unmount();
  timer.fn();
  assert.equal(timers.size, 0);
  assert.equal(frames.size, 0);
});

test("一覧の自動再生成は一度だけで、二度失敗したらユーザーの再試行を待つ", () => {
  const f = componentFixture();
  const { usePopupPositionRecovery } = loadProjectModule(new URL("./usePopupPositionRecovery.tsx", import.meta.url), {
    react: f.react,
    "react/jsx-runtime": f.jsx,
    "react-native": { Button: "Button" },
  });
  const first = f.render(usePopupPositionRecovery);
  first.onPositionTimeout();
  const next = f.render(usePopupPositionRecovery);
  assert.equal(next.attempt, 1);
  assert.equal(next.retry, null);
  first.onPositionTimeout();
  assert.equal(f.render(usePopupPositionRecovery).attempt, 1);
  next.onPositionTimeout();
  const failed = f.render(usePopupPositionRecovery);
  assert.match(failed.retry.props.title, /再試行/);
  failed.retry.props.onPress();
  const fresh = f.render(usePopupPositionRecovery);
  assert.equal(fresh.attempt, 0);
  assert.equal(fresh.retry, null);
});

test("末尾まで残り1物理pxなら到達扱いにせず、補正後の2フレームを確認する", () => {
  const { render, tick, calls } = fixture();
  render();
  tick(0)(0, -359.5, 300, 600);
  assert.deepEqual(calls, [400]);
  tick(16)(0, -360, 300, 600);
  assert.equal(render(), false);
  tick(32)(0, -360, 300, 600);
  assert.equal(render(), true);
});
