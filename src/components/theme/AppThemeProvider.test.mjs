/** 実際のテーマ保存・起動処理を使い、読込不能時の書込防止と復旧を検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { componentFixture } from "../../../scripts/helpers/componentFixture.mjs";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

const SETTINGS_KEY = "theme-settings-v1";
const tick = () => new Promise((resolve) => setImmediate(resolve));

/** ストレージと端末操作だけを差し替え、Providerが公開する設定操作を取り出す。 */
function fixture(initial, backgroundUri = null, colorScheme = "light") {
  const view = componentFixture();
  let stored = initial;
  let readsFail = false;
  let writesFail = false;
  const writes = [];
  const orientations = [];
  const { AppThemeProvider } = loadProjectModule(new URL("./AppThemeProvider.tsx", import.meta.url), {
    react: {
      ...view.react,
      createContext: () => ({ Provider: "ContextProvider" }),
    },
    "react/jsx-runtime": view.jsx,
    "expo-image": { Image: "Image" },
    "expo-splash-screen": { hideAsync: async () => {} },
    "react-native": {
      ActivityIndicator: "ActivityIndicator",
      Alert: { alert() {} },
      Appearance: { setColorScheme() {} },
      Platform: { OS: "web" },
      StyleSheet: { create: (styles) => styles, absoluteFill: {} },
      useColorScheme: () => colorScheme,
      View: "View",
    },
    "@/functions/settings/screenOrientation": {
      applyScreenOrientation: async (mode) => {
        orientations.push(mode);
      },
    },
    "@/functions/settings/themeBackgroundImage": {
      deleteThemeBackgroundImage: async () => {},
      loadThemeBackgroundImageUri: async () => backgroundUri,
      releaseThemeBackgroundImageUri() {},
    },
    "@react-native-async-storage/async-storage": {
      getItem: async (key) => {
        assert.equal(key, SETTINGS_KEY);
        if (readsFail) throw Error("storage unavailable");
        return stored;
      },
      setItem: async (key, input) => {
        assert.equal(key, SETTINGS_KEY);
        if (writesFail) throw Error("disk full");
        writes.push(input);
        stored = input;
      },
    },
  });
  return {
    orientations,
    writes,
    current: () => JSON.parse(stored),
    replaceRaw: (value) => {
      stored = value;
    },
    setReadFailure: (fail) => {
      readsFail = fail;
    },
    setWriteFailure: (fail) => {
      writesFail = fail;
    },
    render: () => view.render(AppThemeProvider, { children: null }).props.value,
    renderColors: () =>
      view.nodes(view.render(AppThemeProvider, { children: null })).find((node) => node.props.value?.resolvedTheme)
        ?.props.value,
  };
}

test("Webでは端末が暗色でも初回は静的HTMLと同じ配色で、設定読込後に端末配色を反映する", async () => {
  const f = fixture(null, null, "dark");
  assert.equal(f.renderColors().resolvedTheme, "light");
  await tick();
  assert.equal(f.renderColors().resolvedTheme, "dark");
  assert.equal(f.renderColors().resolvedOuterTheme, "dark");
});

test("起動時にテーマJSONが壊れている場合は通常編集を止め、再読込後は保存済み配色を保持して編集する", async () => {
  const f = fixture("{broken");
  f.render();
  await tick();
  const failed = f.render();
  await assert.rejects(failed.setOuterMode("light"), /テーマ設定を読み込めないため/u);
  assert.equal(f.writes.length, 0);
  assert.equal(failed.themeLoadState.status, "failed");
  f.replaceRaw(JSON.stringify({ mode: "dark", fullscreenEnabled: true }));
  await failed.reloadThemeSettings();
  const ready = f.render();
  assert.equal(ready.themeLoadState.status, "ready");
  await ready.setOuterMode("light");
  assert.deepEqual([f.current().mode, f.current().fullscreenEnabled, f.current().outerMode], ["dark", true, "light"]);
  assert.deepEqual(f.orientations, ["portrait", "portrait"]);
});

test("バックアップの明示復元は壊れたJSONを置き換えられ、ストレージの一時障害では保存しない", async () => {
  const f = fixture("{broken");
  f.render();
  await tick();
  const failed = f.render();
  const backup = { ...failed.settings, mode: "dark" };
  f.setReadFailure(true);
  await assert.rejects(failed.replaceThemeSettings(backup), /storage unavailable/u);
  assert.deepEqual(f.writes, []);
  f.setReadFailure(false);
  await failed.replaceThemeSettings(backup);
  const ready = f.render();
  assert.equal(ready.themeLoadState.status, "ready");
  assert.equal(f.current().mode, "dark");
});

test("起動時の一時障害が復元時までに直ったら、その端末の背景画像を引き継ぐ", async () => {
  const f = fixture(JSON.stringify({ backgroundImageId: "local-theme" }), "blob:local-theme");
  f.setReadFailure(true);
  f.render();
  await tick();
  const failed = f.render();
  f.setReadFailure(false);
  await failed.replaceThemeSettings({ ...failed.settings, mode: "dark", backgroundImageId: "other-device" });
  const ready = f.render();
  assert.equal(ready.themeLoadState.status, "ready");
  assert.equal(ready.backgroundImageUri, "blob:local-theme");
  assert.equal(f.current().backgroundImageId, "local-theme");
});

test("向きの保存に失敗したら元の向きへ戻し、後続の操作は一度だけ適用する", async () => {
  const f = fixture(null);
  f.render();
  await tick();
  const ready = f.render();
  f.setWriteFailure(true);
  await assert.rejects(ready.setScreenOrientation("landscape"), /disk full/u);
  assert.equal(f.render().settings.screenOrientation, "portrait");
  assert.deepEqual(f.writes, []);
  f.setWriteFailure(false);
  await ready.setScreenOrientation("automatic");
  assert.equal(f.current().screenOrientation, "automatic");
  assert.deepEqual(f.orientations, ["portrait", "landscape", "portrait", "automatic"]);
});
