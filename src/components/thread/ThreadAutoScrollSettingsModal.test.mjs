/** 長押しで調整した項目をまとめて渡し、変更しなかった設定を上書きしない。 */
import assert from "node:assert/strict";
import test from "node:test";
import { componentFixture } from "../../../scripts/helpers/componentFixture.mjs";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

test("長押しの完了と戻る操作では変更した項目だけを返す", () => {
  const f = componentFixture();
  const { ThreadAutoScrollSettingsModal } = loadProjectModule(
    new URL("./ThreadAutoScrollSettingsModal.tsx", import.meta.url),
    {
      react: f.react,
      "react/jsx-runtime": f.jsx,
      "react-native": {
        Modal: "Modal",
        Pressable: "Pressable",
        View: "View",
        Text: "Text",
        ScrollView: "ScrollView",
        StyleSheet: { create: (styles) => styles },
      },
      "@expo/ui": { Host: "Host", Slider: "Slider" },
      "@react-native-async-storage/async-storage": {},
      "@/components/theme/AppThemeProvider": { useAppTheme: () => ({ palette: {} }) },
    },
  );
  const results = [];
  const props = {
    settings: { autoScrollSpeed: 120, autoScrollRefreshIntervalSeconds: 15 },
    onClose: (changes) => results.push(changes && { ...changes }),
  };
  const render = () => f.nodes(f.render(ThreadAutoScrollSettingsModal, props));
  const fields = render().filter((node) => node.props.range);
  const [speed, interval] = fields.map((node) => node.props);
  assert.equal(interval.range.minimum, 5);
  assert.equal(interval.range.maximum, 300);
  assert.equal(interval.range.step, 1);
  render()[0].props.onRequestClose();
  interval.onChange(37);
  render()
    .find((node) => node.type === "Pressable")
    .props.onPress();
  speed.onChange(200);
  render()[0].props.onRequestClose();
  assert.deepEqual(results, [
    undefined,
    { autoScrollRefreshIntervalSeconds: 37 },
    { autoScrollRefreshIntervalSeconds: 37, autoScrollSpeed: 200 },
  ]);
});
