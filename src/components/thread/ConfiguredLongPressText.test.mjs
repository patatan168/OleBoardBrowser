import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";

/** Textの実際のイベントpropsを操作し、時刻経過と取消しを外部境界として制御する。 */
function fixture(platform) {
  const pending = new Map();
  let longPresses = 0;
  let presses = 0;
  let cleanup;
  const jsx = (type, props) => ({ type, props });
  const { ConfiguredLongPressText } = loadTypeScriptModule(
    new URL("./ConfiguredLongPressText.tsx", import.meta.url),
    {
      react: {
        createContext: () => ({}),
        useContext: () => null,
        useCallback: (fn) => fn,
        useRef: (current) => ({ current }),
        useEffect: (fn) => {
          cleanup = fn();
        },
      },
      "react/jsx-runtime": { jsx, jsxs: jsx },
      "react-native": { Platform: { OS: platform }, Text: "Text" },
      "./ThreadCompetingGestureContext": {
        useLongPressGesturePreemption: () => ({ beginPreemption() {}, cancelPreemption() {}, commitPreemption() {} }),
      },
      "./ThreadInteractionTimingContext": { useThreadActionLongPressDelay: () => 320 },
    },
    {
      setTimeout: (fn) => {
        const key = Symbol();
        pending.set(key, fn);
        return key;
      },
      clearTimeout: (key) => pending.delete(key),
    },
  );
  const element = ConfiguredLongPressText({
    nestedLongPress: false,
    onLongPress: () => longPresses++,
    onPress: () => presses++,
  });
  const event = { button: 0, clientX: 100, clientY: 100, persist() {}, stopPropagation() {}, nativeEvent: {} };
  return {
    start: (button = 0) =>
      platform === "web" ? element.props.onPointerDown({ ...event, button }) : element.props.onPressIn(event),
    move: (dx, dy) =>
      element.props.onPointerMove({ ...event, clientX: event.clientX + dx, clientY: event.clientY + dy }),
    cancel: () => (platform === "web" ? element.props.onPointerCancel() : element.props.onPressOut(event)),
    click: () => element.props.onPress(event),
    elapse: () => {
      const fns = [...pending.values()];
      pending.clear();
      fns.forEach((fn) => {
        fn();
      });
    },
    cleanup: () => cleanup(),
    counts: () => ({ longPresses, presses }),
  };
}
for (const platform of ["android", "web"]) {
  test(`${platform}: 実際の押下イベントから長押しが成立し、続くクリックを抑止する`, () => {
    const f = fixture(platform);
    f.start();
    f.elapse();
    f.click();
    assert.deepEqual(f.counts(), { longPresses: 1, presses: 0 });
  });
  test(`${platform}: 途中取消しとアンマウント後に長押しを発火しない`, () => {
    const f = fixture(platform);
    f.start();
    f.cancel();
    f.elapse();
    f.start();
    f.cleanup();
    f.elapse();
    assert.deepEqual(f.counts(), { longPresses: 0, presses: 0 });
  });
}
test("web: 右ボタンでは長押しを開始しない", () => {
  const f = fixture("web");
  f.start(2);
  f.elapse();
  assert.equal(f.counts().longPresses, 0);
});

test("web: 指の小さなぶれは許容し、スワイプ中に長押しを発火しない", () => {
  const moved = fixture("web");
  moved.start();
  moved.move(9, 2);
  moved.elapse();
  assert.equal(moved.counts().longPresses, 0);

  const steady = fixture("web");
  steady.start();
  steady.move(2, 1);
  steady.elapse();
  assert.equal(steady.counts().longPresses, 1);
});
