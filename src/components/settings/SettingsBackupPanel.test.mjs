/** バックアップ画面での二重確定と、離れた画面からの遅延書き出しを防ぐ。 */
import assert from "node:assert/strict";
import test from "node:test";
import { componentFixture } from "../../../scripts/helpers/componentFixture.mjs";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

const tick = () => new Promise((resolve) => setImmediate(resolve));
const snapshot = { sources: [], favoriteBoards: [], ngRules: [], themeSettings: {} };

/** ファイル選択と保存先の境界だけを差し替え、フォームの実際の操作を呼ぶ。 */
function fixture({
  loadSources = async () => [],
  importBackup = async () => snapshot,
  applyBackup = async () => {},
} = {}) {
  const f = componentFixture();
  const exports = [];
  const { SettingsBackupPanel } = loadProjectModule(new URL("./SettingsBackupPanel.tsx", import.meta.url), {
    react: f.react,
    "@react-native-async-storage/async-storage": {},
    "react/jsx-runtime": f.jsx,
    "react-native": {
      Pressable: "Pressable",
      ScrollView: "ScrollView",
      StyleSheet: { create: (value) => value },
      Text: "Text",
      View: "View",
    },
    "@/components/settings/settingsPanelStyles": { settingsPanelStyles: {} },
    "@/components/theme/AppThemeProvider": { useAppTheme: () => ({ isDark: false }) },
    "@/functions/backgroundDat/backgroundDatSettings": { loadBackgroundDatSettings: async () => ({}) },
    "@/functions/memo/responseMemo": { loadResponseMemos: async () => [] },
    "@/functions/notification/notificationSettings": { loadNotificationSettings: async () => ({}) },
    "@/functions/post/kakikomiSettings": { loadKakikomiSettings: async () => ({}) },
    "@/functions/post/postIdentityStorage": { loadPostIdentities: async () => [] },
    "@/functions/settings/settingsBackup": {
      importSettingsBackup: importBackup,
      exportSettingsBackup: async (value) => {
        exports.push(value);
        return "downloaded";
      },
    },
    "@/functions/settings/themeSettings": {
      createPortableThemeSettings: (value) => value,
      loadThemeSettings: async () => ({}),
    },
    "@/functions/source/sourceStorage": { loadSources },
    "@/functions/thread/boardWordMarkers": { loadBoardWordMarkers: async () => [] },
    "@/functions/thread/responseAliasStorage": { loadResponseAliases: async () => [] },
    "@/functions/upload/uploadHistory": { loadUploadHistory: async () => [] },
  });
  const props = { visible: true, favoriteBoards: [], mediaSettings: {}, uploadSettings: {}, onImport: applyBackup };
  const render = () => f.nodes(f.render(SettingsBackupPanel, props));
  const button = (text) =>
    render().find((node) => node.type === "Pressable" && node.props.children.props.children === text);
  return { exports, props, render, button };
}

test("復元ボタンへ押下が続けて届いても置き換えは一回だけ実行する", async () => {
  let calls = 0;
  const f = fixture({
    applyBackup: async () => {
      calls++;
    },
  });
  f.button("ファイルを選択").props.onPress();
  await tick();
  const apply = f.button("置き換える").props.onPress;
  apply();
  apply();
  await tick();
  assert.equal(calls, 1);
});

test("設定を閉じてから遅れて読み込みが終わってもファイル出力を始めない", async () => {
  let finishLoad;
  const f = fixture({
    loadSources: () =>
      new Promise((resolve) => {
        finishLoad = resolve;
      }),
  });
  f.button("バックアップを書き出す").props.onPress();
  f.props.visible = false;
  f.render();
  f.props.visible = true;
  f.render();
  finishLoad([]);
  await tick();
  assert.deepEqual(f.exports, []);
  assert.ok(f.button("バックアップを書き出す"));
});

test("書き出しで取得保留は保存し、端末固有の保存先は含めない", async () => {
  const f = fixture();
  f.props.mediaSettings = {
    alwaysDeferThumbnails: true,
    saveDirectoryUri: "content://local",
    saveDirectoryName: "local",
  };
  f.button("バックアップを書き出す").props.onPress();
  await tick();
  const { mediaSettings } = f.exports[0];
  assert.equal(mediaSettings.alwaysDeferThumbnails, true);
  assert.ok(!("saveDirectoryUri" in mediaSettings));
  assert.ok(!("saveDirectoryName" in mediaSettings));
});
