/** 実際の設定画面が読込エラーと再試行を表示し、編集フォームを隠すことを確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";

const jsx = (type, props) => (typeof type === "function" ? type(props) : { type, ...props });
const native = {
  View: "View",
  Text: "Text",
  Pressable: "Pressable",
  ScrollView: "ScrollView",
  Switch: "Switch",
  StyleSheet: { create: (v) => v },
  Platform: { OS: "android" },
  useWindowDimensions: () => ({ width: 400, height: 800 }),
};
const shared = {
  "@/components/settings/settingsPanelStyles": { settingsPanelStyles: {} },
  "./SettingsToggleRow": { SettingsToggleRow: "SettingsToggleRow" },
  "@/components/common/usePopupLayout": loadTypeScriptModule(new URL("../common/usePopupLayout.ts", import.meta.url), {
    "@/components/common/useWindowDimensions": { useWindowDimensions: native.useWindowDimensions },
  }),
  "react/jsx-runtime": { jsx, jsxs: jsx },
  "react-native": native,
  "@/components/theme/AppThemeProvider": { useAppTheme: () => ({ isDark: false }) },
};
const { SettingsLoadState } = loadTypeScriptModule(new URL("./SettingsLoadState.tsx", import.meta.url), shared);
function flatten(node) {
  if (Array.isArray(node)) return node.flatMap(flatten);
  if (!node || typeof node !== "object") return [node];
  return [node, ...flatten(node.children)];
}
test("読込失敗はエラーと操作できる再試行ボタンを表示する", async () => {
  let retries = 0;
  const tree = flatten(
    SettingsLoadState({
      message: "read failed",
      retry: async () => {
        retries++;
      },
    }),
  );
  assert.ok(tree.includes("read failed"));
  assert.ok(!tree.includes("読み込み中…"));
  const button = tree.find((n) => n?.type === "Pressable");
  await button.onPress();
  assert.equal(retries, 1);
});
test("通知設定の未読込時は共通エラー表示へ到達し、スイッチを表示しない", () => {
  const { NotificationSettingsPanel } = loadTypeScriptModule(
    new URL("./NotificationSettingsPanel.tsx", import.meta.url),
    {
      ...shared,
      "./SettingsLoadState": { SettingsLoadState },
      "./useSettingsPanel": {
        useSettingsPanel: () => ({ settings: null, saving: false, message: "disk error", retry: async () => {} }),
      },
      "@/functions/notification/notificationSettings": {},
      "@/functions/notification/ownReplyNotification": {},
    },
  );
  const tree = flatten(NotificationSettingsPanel({ visible: true }));
  assert.ok(tree.includes("disk error"));
  assert.ok(tree.includes("再試行"));
  assert.ok(!tree.some((n) => n?.type === "SettingsToggleRow"));
});
test("バックグラウンド設定の未読込時もエラーと再試行へ到達する", () => {
  const { BackgroundDatSettingsPanel } = loadTypeScriptModule(
    new URL("./BackgroundDatSettingsPanel.tsx", import.meta.url),
    {
      ...shared,
      react: { useMemo: (f) => f(), useState: (v) => [v, () => {}] },
      "./SettingsLoadState": { SettingsLoadState },
      "./useSettingsPanel": {
        useSettingsPanel: () => ({ settings: null, saving: false, message: "disk error", retry: async () => {} }),
      },
      "@/components/common/BoardPicker": {},
      "@/components/common/ResponseSearchControls": {},
      "@/components/settings/NotificationSettingsPanel": {},
      "@/constants/feedbackColors": { FEEDBACK_COLORS: { dark: { danger: "red" } } },
      "@/constants/theme": { LINK_COLORS: { dark: "blue" } },
      "@/functions/backgroundDat/backgroundDatSettings": {},
      "@/functions/backgroundDat/backgroundDatTask": {},
      "@/functions/board/boardDisplay": { mergeBoardOptions: () => [] },
      "@/functions/common/searchQuery": {},
    },
  );
  const tree = flatten(BackgroundDatSettingsPanel({ visible: true, boards: [], favoriteBoards: [] }));
  assert.ok(tree.includes("disk error"));
  assert.ok(tree.includes("再試行"));
  assert.ok(!tree.some((n) => n?.type === "SettingsToggleRow"));
});

test("書き込み履歴設定を読めない場合は保存スイッチを表示せず再試行できる", () => {
  const { KakikomiLogPanel } = loadTypeScriptModule(new URL("./KakikomiLogPanel.tsx", import.meta.url), {
    ...shared,
    react: { useState: (v) => [v, () => {}] },
    "./SettingsLoadState": { SettingsLoadState },
    "./useSettingsPanel": {
      useSettingsPanel: () => ({ settings: null, saving: false, message: "disk error", retry: async () => {} }),
    },
    "@/functions/post/kakikomiSettings": {},
    "@/functions/post/kakikomiLog": {},
  });
  const tree = flatten(KakikomiLogPanel());
  assert.ok(tree.includes("disk error"));
  assert.ok(tree.includes("再試行"));
  assert.ok(!tree.some((n) => n?.type === "SettingsToggleRow"));
});

test("板別設定を読めない場合は追加・編集フォームを表示せず再試行できる", () => {
  const { PostIdentityManager } = loadTypeScriptModule(new URL("../post/PostIdentityManager.tsx", import.meta.url), {
    ...shared,
    react: { useState: (v) => [v, () => {}], useMemo: (f) => f(), useEffect: () => {} },
    "@/components/settings/SettingsLoadState": { SettingsLoadState },
    "@/components/settings/useSettingsPanel": {
      useSettingsPanel: () => ({ settings: null, saving: false, message: "disk error", retry: async () => {} }),
    },
    "@/components/common/BoardPicker": {},
    "@/components/common/ResponseSearchControls": {},
    "@/components/common/SearchOrMode": {},
    "@/constants/contrastColors": { LIGHT_MODE_CONTRAST_COLORS: {} },
    "@/constants/feedbackColors": { FEEDBACK_COLORS: { dark: {}, light: {} } },
    "@/constants/theme": { LINK_COLORS: { dark: "blue" } },
    "@/functions/board/boardDisplay": { mergeBoardOptions: () => [] },
    "@/functions/common/favoriteSearch": {},
    "@/functions/common/searchQuery": {},
    "@/functions/post/boardIdentitySettings": {
      groupBoardSettings: () => ({ favoriteSettings: [], otherSettings: [] }),
    },
    "@/functions/post/postIdentityStorage": {},
  });
  const tree = flatten(PostIdentityManager({ visible: true, boards: [], favoriteBoards: [] }));
  assert.ok(tree.includes("disk error"));
  assert.ok(tree.includes("再試行"));
  assert.ok(!tree.includes("設定を追加"));
});
