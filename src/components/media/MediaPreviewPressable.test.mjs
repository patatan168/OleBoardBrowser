/** サイズ制限中のプレビューが、カードのボタンを一時的に取得操作へ切り替えることを検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { componentFixture } from "../../../scripts/helpers/componentFixture.mjs";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";

test("同じボタンを取得操作に切り替え、最新の操作が解除されたら元の表示操作へ戻す", () => {
  const fixture = componentFixture();
  const { MediaPreviewPressable } = loadTypeScriptModule(new URL("./MediaPreviewPressable.tsx", import.meta.url), {
    react: { ...fixture.react, createContext: () => ({ Provider: "Provider" }) },
    "react/jsx-runtime": fixture.jsx,
    "react-native": { Platform: { OS: "web" }, Pressable: "Pressable" },
  });
  const calls = [];
  const props = {
    accessibilityLabel: "画像を開く",
    accessibilityRole: "button",
    accessibilityState: { busy: true },
    onPress: () => calls.push("open"),
  };
  const card = MediaPreviewPressable(props);
  const render = () => fixture.render(card.type, card.props);
  const register = render().props.value;
  const removePrevious = register({ label: "前の画像を取得", onPress: () => calls.push("previous") });
  const removeCurrent = register({ label: "画像を取得", onPress: () => calls.push("acquire") });
  removePrevious();

  const button = render().props.children;
  assert.equal(button.type, "Pressable");
  assert.equal(button.props.accessibilityRole, "button");
  assert.equal(button.props.accessibilityLabel, "画像を取得");
  assert.equal(button.props.accessibilityState, undefined);
  button.props.onPress({ stopPropagation: () => calls.push("stop") });
  removeCurrent();

  const restored = render().props.children;
  assert.equal(restored.props.accessibilityRole, "button");
  assert.equal(restored.props.accessibilityLabel, "画像を開く");
  assert.equal(restored.props.accessibilityState.busy, true);
  restored.props.onPress();
  assert.deepEqual(calls, ["stop", "acquire", "open"]);

  const checkbox = MediaPreviewPressable({ accessibilityRole: "checkbox", accessibilityState: { checked: true } });
  assert.equal(checkbox.type, "Pressable");
  assert.equal(checkbox.props.accessibilityState.checked, true);
});
