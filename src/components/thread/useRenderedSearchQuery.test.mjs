/** 検索語の反映タイミングと未確定のタイマーの破棄を検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";

function fixture(os) {
  let settled = "";
  let previous;
  let cleanup;
  const timers = new Set();
  const delays = [];
  const previousQuery = { current: "" };
  const { useRenderedSearchQuery } = loadTypeScriptModule(
    new URL("./useRenderedSearchQuery.ts", import.meta.url),
    {
      "react-native": { Platform: { OS: os } },
      react: {
        useRef: () => previousQuery,
        useDeferredValue: () => "遅延中",
        useState: () => [
          settled,
          (value) => {
            settled = value;
          },
        ],
        useEffect(effect, [query]) {
          if (query === previous) return;
          previous = query;
          cleanup?.();
          cleanup = effect();
        },
      },
    },
    {
      setTimeout(callback, delay) {
        delays.push(delay);
        timers.add(callback);
        return callback;
      },
      clearTimeout: (callback) => timers.delete(callback),
    },
  );
  return { render: useRenderedSearchQuery, timers, delays, unmount: () => cleanup?.() };
}

test("Androidは最後の入力だけを反映し、解除や画面破棄でタイマーを取り消す", () => {
  const { render, timers, unmount } = fixture("android");
  assert.equal(render("猫"), "");
  assert.equal(render("猫画像"), "");
  assert.equal(timers.size, 1);
  for (const callback of timers) callback();
  assert.equal(render("猫画像"), "猫画像");
  assert.equal(render("犬"), "猫画像");
  assert.equal(render("   "), "   ");
  assert.equal(timers.size, 0);
  assert.equal(render("鳥"), "   ");
  unmount();
  assert.equal(timers.size, 0);
});

test("Android以外はReactの遅延値を使い、空欄は即時反映する", () => {
  const { render, timers } = fixture("ios");
  assert.equal(render("猫"), "遅延中");
  assert.equal(render(""), "");
  assert.equal(timers.size, 0);
});

test("Androidは空欄からの一括入力だけ待機を短縮し、連続入力や絵文字1文字は通常どおり待つ", () => {
  const { render, delays, timers } = fixture("android");
  for (const query of ["猫画像", "猫画像集", "", "猫", "猫画", "猫画像", " ", "🐈", "", "🐈猫"]) render(query);
  assert.deepEqual(delays, [32, 90, 90, 90, 90, 90, 32]);
  assert.equal(timers.size, 1);
});
