/** 接触中の再描画で認識を継続し、最新の通知先と競合中断を使うことを確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { componentFixture } from "../../../scripts/helpers/componentFixture.mjs";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";

test("最後の指が離れたときだけ最新の通知先に伝え、長押しは現在の接触だけを中断する", () => {
  const fixture = componentFixture();
  const handlers = {};
  const native = { runOnJS: () => native };
  for (const name of ["onTouchesDown", "onTouchesUp", "onTouchesCancelled", "onFinalize"]) {
    native[name] = (callback) => {
      handlers[name] = callback;
      return native;
    };
  }
  const { useThreadScrollGesture } = loadTypeScriptModule(new URL("./useThreadScrollGesture.ts", import.meta.url), {
    react: fixture.react,
    "react-native-gesture-handler": { Gesture: { Native: () => native, Simultaneous: (...gestures) => gestures } },
  });
  const events = [];
  const options = {
    simultaneousGesture: {},
    onScrollTouchStart: () => events.push("down"),
    onScrollTouchRelease: () => events.push("old"),
    onScrollTouchCancel: () => events.push("cancel"),
    ignoreHistorySwipe: () => events.push("history"),
  };
  const first = fixture.render(useThreadScrollGesture, options);
  handlers.onTouchesDown({}, { fail: () => events.push("fail") });
  const next = fixture.render(useThreadScrollGesture, { ...options, onScrollTouchRelease: () => events.push("up") });
  assert.equal(next.composedScrollGesture, first.composedScrollGesture);
  assert.deepEqual(next.composedScrollGesture, [native, options.simultaneousGesture]);
  handlers.onTouchesUp({ numberOfTouches: 1 });
  assert.deepEqual(events, ["down"]);
  handlers.onTouchesUp({ numberOfTouches: 0 });
  handlers.onFinalize();
  next.cancelCompetingTouchGesture();
  handlers.onTouchesDown({}, { fail: () => events.push("fail") });
  next.cancelCompetingTouchGesture();
  handlers.onTouchesCancelled();
  assert.deepEqual(events, ["down", "up", "history", "down", "fail", "history", "cancel"]);
});
