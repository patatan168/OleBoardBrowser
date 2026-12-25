/** 長押しの重複と画面を閉じるタイミングによるタイマーの残留を検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { componentFixture } from "../../../scripts/helpers/componentFixture.mjs";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";

test("重複した長押しでもタイマーは1本で、指を離すか画面を閉じると一度だけ保存する", () => {
  for (const release of [true, false]) {
    const f = componentFixture();
    const timers = new Map();
    let id = 0;
    const commits = [];
    const { NumericStepper } = loadTypeScriptModule(
      new URL("./NumericStepper.tsx", import.meta.url),
      {
        react: f.react,
        "react/jsx-runtime": f.jsx,
        "react-native": {
          StyleSheet: { create: (s) => s },
          Pressable: "Pressable",
          View: "View",
          Text: "Text",
          TextInput: "TextInput",
        },
        "@/components/theme/AppThemeProvider": { useAppTheme: () => ({}) },
      },
      {
        setInterval: (run) => {
          timers.set(id, run);
          return id++;
        },
        clearInterval: (key) => timers.delete(key),
        setTimeout,
        clearTimeout,
      },
    );
    const [minus, , plus] = f.render(NumericStepper, {
      value: 10,
      minimum: 0,
      maximum: 50,
      step: 1,
      onCommit: (v) => commits.push(v),
    }).props.children;
    plus.props.onLongPress();
    minus.props.onLongPress();
    assert.equal(timers.size, 1);
    timers.get(0)();
    if (release) {
      plus.props.onPressOut();
      minus.props.onPressOut();
      assert.equal(timers.size, 0);
    }
    f.render(() => null);
    assert.equal(timers.size, 0);
    assert.deepEqual(commits, [12]);
  }
});
