import assert from "node:assert/strict";
import test from "node:test";
import { componentFixture } from "../../../scripts/helpers/componentFixture.mjs";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

/** 同じ行の再描画を挟み、長押し開始後の操作対象と確定回数を記録する。 */
function createFlick(os = "android") {
  const f = componentFixture();
  const { useResponseLongPressFlick } = loadProjectModule(new URL("./useResponseLongPressFlick.ts", import.meta.url), {
    react: f.react,
    "react-native": { Platform: { OS: os } },
  });
  const calls = [];
  const handlers = {
    onStart: (item) => calls.push(["start", item.index]),
    onMove: (item) => calls.push(["move", item.index]),
    onEnd: (item) => calls.push(["end", item.index]),
    onCancel: () => calls.push(["cancel"]),
  };
  const render = (overrides) => f.render(useResponseLongPressFlick, { ...handlers, ...overrides });
  return { render, calls };
}

test("字下げで始めたネイティブフリックは行のタッチ通知と競合せず、同じレスで一度だけ確定する", () => {
  const { render, calls } = createFlick();
  const flick = render();
  const event = { pageX: 6, pageY: 90 };
  flick.begin({ index: 52 }, event);
  assert.equal(render(), flick);
  assert.equal(flick.responderProps.onMoveShouldSetResponderCapture(), false);
  flick.responderProps.onTouchMove(event);
  flick.responderProps.onTouchEnd(event);
  flick.responderProps.onResponderTerminate();
  flick.move(event);
  flick.finish(event);
  flick.cancel();
  assert.deepEqual(calls, [
    ["start", 52],
    ["move", 52],
    ["end", 52],
  ]);
});

test("本文の長押しは再描画後も元のレスを追跡し、取消と離指を重複させない", () => {
  const { render, calls } = createFlick();
  const flick = render();
  const event = { nativeEvent: { pageX: 100, pageY: 30 } };
  flick.begin({ index: 12 }, event);
  assert.equal(flick.allowTermination(), false);
  const next = render({ onEnd: (item) => calls.push(["new", item.index]) });
  next.responderProps.onResponderMove(event);
  next.responderProps.onTouchEnd(event);
  next.responderProps.onResponderRelease(event);
  assert.equal(next.allowTermination(), true);
  next.begin({ index: 51 }, event);
  next.responderProps.onTouchCancel();
  next.responderProps.onResponderTerminate();
  next.finish(event);
  assert.deepEqual(calls, [["start", 12], ["move", 12], ["new", 12], ["start", 51], ["cancel"]]);
});

test("Webは長押しでメニューを開き、離指で操作を実行しない", () => {
  const { render, calls } = createFlick("web");
  const flick = render();
  flick.begin({ index: 51 }, { pageX: 4, pageY: 20 });
  flick.finish({ pageX: 60, pageY: 20 });
  assert.deepEqual(calls, [["start", 51]]);
});
