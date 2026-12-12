/** 板・テーマ・有効状態の切替と本文キャッシュの解放を検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { componentFixture } from "../../../scripts/helpers/componentFixture.mjs";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

test("現在の板だけへ照合器を配り、切替・無効化・メモリ解放を反映する", () => {
  const f = componentFixture();
  let dark = false;
  let cleanup;
  let unregistered = 0;
  const { BoardWordMarkerProvider } = loadProjectModule(new URL("./BoardWordMarkerProvider.tsx", import.meta.url), {
    react: { ...f.react, useId: () => "provider" },
    "react/jsx-runtime": f.jsx,
    "./BoardWordMarkerContext": { BoardWordMarkerContext: "Context" },
    "@/components/theme/AppThemeProvider": { useAppTheme: () => ({ isDark: dark }) },
    "@react-native-async-storage/async-storage": {},
    "@/functions/common/runtimeMemoryCleanup": {
      registerRuntimeMemoryCleanup: (_key, run) => {
        cleanup = run;
        return () => {
          unregistered++;
        };
      },
    },
  });
  const settings = [{ boardUrl: "https://example.com/a", words: ["apple"], color: "blue", enabled: true }];
  const render = (boardUrl, value = settings) =>
    f.render(BoardWordMarkerProvider, { boardUrl, settings: value, children: "body" }).props.value;
  const first = render("https://example.com/a/");
  const ranges = first.ranges("Apple");
  assert.equal(ranges.length, 1);
  assert.equal(render("https://example.com/a/"), first);
  cleanup();
  assert.notEqual(first.ranges("Apple"), ranges);
  dark = true;
  const themed = render("https://example.com/a");
  assert.notEqual(themed.backgroundColor, first.backgroundColor);
  assert.equal(unregistered, 1);
  assert.equal(render("https://example.com/b"), null);
  assert.equal(unregistered, 2);
  assert.equal(render("https://example.com/a", [{ ...settings[0], enabled: false }]), null);
  assert.equal(render("https://example.com/a", []), null);
});
