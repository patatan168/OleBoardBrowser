/** 実際の設定コンポーネントを操作し、板別編集と保存失敗・重複操作を確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { componentFixture } from "../../../scripts/helpers/componentFixture.mjs";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

const boardA = { name: "板A", url: "https://example.com/a/" };
const boardB = { name: "板B", url: "https://example.com/b/" };
const tick = () => new Promise(setImmediate);
function fixture() {
  const f = componentFixture();
  let settings = [{ boardUrl: "https://example.com/b", words: ["別の板"], color: "blue", enabled: true }];
  let saveError;
  let pending;
  let saves = 0;
  const { WordMarkerSettingsPanel } = loadProjectModule(
    new URL("./WordMarkerSettingsPanel.tsx", import.meta.url),
    {
      react: f.react,
      "react/jsx-runtime": f.jsx,
      "react-native": {
        Pressable: "Pressable",
        ScrollView: "ScrollView",
        Text: "Text",
        TextInput: "TextInput",
        View: "View",
        StyleSheet: { create: (s) => s },
      },
      "@/constants/theme": { INPUT_PLACEHOLDER_COLOR: "gray" },
      "@expo/ui": { Host: "Host", Switch: "Switch" },
      "@/components/common/BoardPicker": { BoardPicker: "BoardPicker" },
      "@/components/theme/AppThemeProvider": {
        useAppTheme: () => ({
          isDark: false,
          palette: { text: "black", link: "blue", surface: "white", secondaryText: "gray" },
        }),
      },
      "@react-native-async-storage/async-storage": { default: {} },
    },
    { Error },
  );
  const render = () =>
    f.nodes(
      f.render(WordMarkerSettingsPanel, {
        boards: [boardA, boardB],
        initialBoardUrl: boardA.url,
        settings,
        onSave: async (next, displayed) => {
          saves++;
          assert.equal(displayed, settings);
          if (pending) await pending;
          if (saveError) throw new Error(saveError);
          settings = next;
        },
      }),
    );
  const input = () => render().find((n) => n.type === "TextInput");
  const button = (name) =>
    render().find(
      (n) =>
        n.type === "Pressable" && (n.props.accessibilityLabel === name || n.props.children?.props?.children === name),
    );
  const press = async (name) => {
    assert.ok(button(name), name);
    button(name).props.onPress();
    await tick();
  };
  return {
    render,
    input,
    press,
    settings: () => settings,
    saves: () => saves,
    fail: (e) => {
      saveError = e;
    },
    pause: (p) => {
      pending = p;
    },
  };
}

test("追加・編集・削除・色・無効化と板の切替が他板のワードを保持する", async () => {
  const f = fixture();
  f.input().props.onChangeText("地震");
  await f.press("ワードを追加");
  assert.deepEqual(Array.from(f.settings().find((s) => s.boardUrl.endsWith("/a")).words), ["地震"]);
  await f.press("ワード「地震」を編集");
  f.input().props.onChangeText("a+b");
  await f.press("ワードを更新");
  await f.press("マーカー色：赤");
  const toggle = f.render().find((n) => n.type === "Switch");
  toggle.props.onValueChange(false);
  await tick();
  assert.equal(f.settings().find((s) => s.boardUrl.endsWith("/a")).enabled, false);
  assert.equal(f.settings().find((s) => s.boardUrl.endsWith("/a")).color, "red");
  await f.press("マーカーを設定する板を選ぶ");
  f.render()
    .find((n) => n.type === "BoardPicker")
    .props.onSelect(boardB);
  assert.ok(f.render().some((n) => n.props.accessibilityLabel === "ワード「別の板」を編集"));
  await f.press("マーカーを設定する板を選ぶ");
  await f.press("板の選択をやめる");
  assert.ok(f.render().some((n) => n.props.accessibilityLabel === "ワード「別の板」を編集"));
  await f.press("マーカーを設定する板を選ぶ");
  f.render()
    .find((n) => n.type === "BoardPicker")
    .props.onSelect(boardA);
  await f.press("ワード「a+b」を削除");
  assert.equal(f.settings().length, 1);
  assert.deepEqual(Array.from(f.settings()[0].words), ["別の板"]);
});

test("保存失敗で入力を保持し、連続送信と同じ語の重複を保存しない", async () => {
  const f = fixture();
  f.input().props.onChangeText("Apple");
  f.fail("書込み失敗");
  await f.press("ワードを追加");
  assert.equal(f.input().props.value, "Apple");
  assert.ok(f.render().some((n) => n.props.accessibilityRole === "alert" && n.props.children === "書込み失敗"));
  f.fail(undefined);
  let release;
  f.pause(
    new Promise((resolve) => {
      release = resolve;
    }),
  );
  const node = f.render().find((n) => n.type === "TextInput");
  node.props.onSubmitEditing();
  node.props.onSubmitEditing();
  assert.equal(f.saves(), 2);
  release();
  await tick();
  assert.equal(f.input().props.value, "");
  f.input().props.onChangeText("apple");
  await f.press("ワードを追加");
  assert.equal(f.saves(), 2);
  assert.ok(f.render().some((n) => n.props.children === "同じワードが登録されています"));
});
