/** 末尾追従の監視と親への通知を、要求の入れ替えと寸法変更の順序で検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import * as navigation from "./responseEndNavigation.ts";

const geometry = { correctionPending: false, endOffset: 100, footerHeight: 64, layoutReady: true, maximumOffset: 164 };
const request = (requestId, nativeOffset = 0, modelRevision = 1) => ({
  geometry,
  modelRevision,
  nativeObservationFresh: true,
  nativeOffset,
  nativeScrollRevision: 1,
  owner: "latest-jump",
  requestId,
  type: "REQUEST",
});

/** 時計を進めず、現在予約されている監視と通知の順序だけを操作する。 */
function fixture() {
  let nextId = 0;
  const timers = new Map();
  const terminal = [];
  const effects = [];
  const { createResponseEndNavigationController } = loadTypeScriptModule(
    new URL("./responseEndNavigationController.ts", import.meta.url),
    { "./responseEndNavigation": navigation },
    {
      setTimeout(callback, delay) {
        timers.set(++nextId, { callback, delay });
        return nextId;
      },
      clearTimeout(id) {
        timers.delete(id);
      },
    },
  );
  const controller = createResponseEndNavigationController();
  controller.setHandlers({
    onStateChange() {},
    onEffect: (effect) => effects.push(effect),
    onTerminal: (effect) => terminal.push(effect),
  });
  return {
    ...controller,
    terminal,
    effects,
    timerIds: (delay) => [...timers.keys()].filter((id) => timers.get(id).delay === delay),
    fire(id) {
      const pending = timers.get(id);
      assert.ok(pending);
      timers.delete(id);
      pending.callback();
    },
  };
}

test("要求が交代した時点で旧監視を取り消し、新しい要求だけを監視する", () => {
  const f = fixture();
  f.dispatch(request(1));
  const [oldWatchdog] = f.timerIds(500);
  f.dispatch(request(2));
  const [newWatchdog] = f.timerIds(500);
  assert.notEqual(newWatchdog, oldWatchdog);
  assert.deepEqual(f.timerIds(500), [newWatchdog]);
  f.fire(newWatchdog);
  assert.equal(f.getState().watchdogs, 1);
  assert.equal(f.effects.at(-1).requestId, 2);
  assert.equal(f.effects.at(-1).type, "SCROLL_TO_END");
  for (const id of f.timerIds(0)) f.fire(id);
  assert.deepEqual(
    f.terminal.map((event) => [event.requestId, event.outcome]),
    [[1, "interrupted"]],
  );
});

test("モデル更新は同じ要求の監視を付け替え、同じモデルの寸法更新では監視を維持する", () => {
  const f = fixture();
  f.dispatch(request(1));
  const [oldWatchdog] = f.timerIds(500);
  f.dispatch({ type: "MODEL_CHANGED", modelRevision: 2 });
  const [newWatchdog] = f.timerIds(500);
  assert.notEqual(newWatchdog, oldWatchdog);
  f.dispatch({ type: "LAYOUT_INVALIDATED", modelRevision: 2 });
  assert.deepEqual(f.timerIds(500), [newWatchdog]);
  f.fire(newWatchdog);
  assert.equal(f.getState().watchdogs, 1);
});

test("同じ要求の寸法が再確定した場合は、現在の到達だけを要求発行後に通知する", () => {
  const f = fixture();
  f.dispatch(request(1, 100));
  f.dispatch({ type: "LAYOUT_INVALIDATED", modelRevision: 1 });
  f.dispatch({ ...request(1, 100), type: "LAYOUT_CHANGED" });
  assert.equal(f.getState().status, "settled");
  assert.equal(f.terminal.length, 0);
  for (const id of f.timerIds(0)) f.fire(id);
  assert.equal(f.terminal.length, 1);
  assert.equal(f.terminal[0].outcome, "settled");
});

test("解除後は予約済みの監視と通知を破棄し、遅れて届いたイベントも無視する", () => {
  const f = fixture();
  f.dispatch(request(1));
  f.dispatch(request(2));
  assert.equal(f.timerIds(500).length + f.timerIds(0).length, 2);
  f.clearPending();
  f.dispatch(request(3));
  assert.deepEqual(f.timerIds(500), []);
  assert.deepEqual(f.timerIds(0), []);
  assert.equal(f.getState().requestId, 2);
});
