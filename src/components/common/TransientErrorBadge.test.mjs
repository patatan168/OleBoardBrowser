/** 一時通知が操作を妨げず、自動終了・文言変更・離脱時のタイマー解除を行うことを確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { componentFixture } from "../../../scripts/helpers/componentFixture.mjs";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

/** 画面要素と時計の境界だけを置換して通知本体を実行する。 */
function setup() {
  const f = componentFixture();
  const timers = [],
    cleared = [];
  const { TransientErrorBadge } = loadProjectModule(
    new URL("./TransientErrorBadge.tsx", import.meta.url),
    {
      react: f.react,
      "react/jsx-runtime": f.jsx,
      "react-native": { View: "View", Text: "Text", StyleSheet: { create: (value) => value } },
    },
    {
      setTimeout(callback, ms) {
        timers.push({ callback, ms });
        return timers.length;
      },
      clearTimeout(id) {
        cleared.push(id);
      },
    },
  );
  return { ...f, timers, cleared, TransientErrorBadge };
}

for (const tone of ["error", "neutral", "warning"]) {
  test(`${tone}もポップアップを開かず、操作を透過して4.5秒で消える`, () => {
    const f = setup();
    let dismissed = 0;
    const tree = f.render(f.TransientErrorBadge, {
      tone,
      message: "板に接続できませんでした",
      onDismiss: () => dismissed++,
    });
    assert.equal(tree.type, "View");
    assert.equal(tree.props.pointerEvents, "none");
    assert.equal(tree.props.accessibilityRole, "alert");
    assert.equal(f.nodes(tree).find((node) => node.type === "Text").props.children, "板に接続できませんでした");
    assert.equal(f.timers[0].ms, 4500);
    f.timers[0].callback();
    assert.equal(dismissed, 1);
  });
}

test("別の通知への切替と離脱で古いタイマーを解除する", () => {
  const f = setup();
  const props = { message: "板に接続できませんでした", onDismiss() {}, durationMs: 2500 };
  f.render(f.TransientErrorBadge, props);
  f.render(f.TransientErrorBadge, { ...props, message: "スレッドに接続できませんでした" });
  assert.deepEqual(f.cleared, [1]);
  assert.equal(f.timers[1].ms, 2500);
  f.render(() => null, {});
  assert.deepEqual(f.cleared, [1, 2]);
});

test("空の通知はバッジを描画せず、タイマーを開始しない", () => {
  const f = setup();
  assert.equal(f.render(f.TransientErrorBadge, { message: "", onDismiss() {} }), null);
  assert.deepEqual(f.timers, []);
});
