/** Webのスクロール命令が、到達・期限・明示操作で解放されることを検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";
import { SCROLL_GESTURE_IDLE_DELAY_MS } from "./scrollGestureLifecycle.ts";

/** 取消済みタイマーも実行して、古い通知が新しい命令を消さないことを確認できるようにする。 */
function fixture() {
  const timers = [];
  const { createWebScrollCommand } = loadProjectModule(
    new URL("./webScrollCommand.ts", import.meta.url),
    {},
    {
      setTimeout(run, delay) {
        timers.push({ run, delay, cancelled: false });
        return timers.length - 1;
      },
      clearTimeout(id) {
        timers[id].cancelled = true;
      },
    },
  );
  return { command: createWebScrollCommand(), timers };
}

test("移動中と到達時は命令への応答とし、次のイベントから利用者のスクロールとして扱う", () => {
  const { command, timers } = fixture();
  command.begin(200, 0);
  assert.equal(timers[0].delay, SCROLL_GESTURE_IDLE_DELAY_MS);
  assert.equal(command.observe(100), true);
  assert.equal(command.observe(200), true);
  assert.equal(timers[0].cancelled, true);
  assert.equal(command.observe(199), false);
});

test("上書き前のタイマーは次の命令を解除せず、最新のタイマーが期限を処理する", () => {
  const { command, timers } = fixture();
  command.begin(100, 0);
  command.begin(1000, 100, true);
  assert.equal(timers[0].cancelled, true);
  assert.equal(timers[1].delay, 2_000);
  timers[0].run();
  assert.equal(command.observe(100), true);
  timers[1].run();
  assert.equal(command.observe(900), false);
});

test("同じ座標への命令は次のタスクで期限切れになり、明示操作では即時に解除できる", () => {
  const { command, timers } = fixture();
  command.begin(100, 100, true);
  assert.equal(timers[0].delay, 0);
  timers[0].run();
  assert.equal(command.observe(120), false);
  command.begin(300, 120, true);
  command.clear();
  assert.equal(timers[1].cancelled, true);
  assert.equal(command.observe(130), false);
});

test("自動スクロールの1pxずつの移動は次のフレームでも手動操作に切り替わらない", () => {
  const { command, timers } = fixture();
  for (let offset = 0; offset < 60; offset++) {
    command.begin(offset + 1, offset);
    assert.equal(timers[offset].delay, SCROLL_GESTURE_IDLE_DELAY_MS);
    assert.equal(command.observe(offset + 1), true);
  }
  assert.equal(command.observe(65), false);
});
