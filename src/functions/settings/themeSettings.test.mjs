import assert from "node:assert/strict";
import test from "node:test";
import {
  createPortableThemeSettings,
  DEFAULT_BACKGROUND_IMAGE_OPACITY,
  DEFAULT_RESPONSE_SURFACE_OPACITY,
  DEFAULT_THEME_PALETTES,
  DEFAULT_VISITED_SURFACE_OPACITY,
  isThemeBackgroundImageVisible,
  normalizeThemeSettings,
  resolveThemeStateSurfaceColor,
  withColorOpacity,
} from "./themeSettings.ts";

test("旧形式のテーマ設定へカスタム配色と背景画像の既定値を補完する", () => {
  assert.deepEqual(normalizeThemeSettings({ mode: "dark", outerMode: "light" }), {
    mode: "dark",
    outerMode: "light",
    screenOrientation: "portrait",
    landscapeFooterPosition: "right",
    landscapeHeaderButtonHeight: 48,
    landscapeFooterButtonHeight: 48,
    fullscreenEnabled: false,
    customColorsEnabled: false,
    customPalettes: DEFAULT_THEME_PALETTES,
    backgroundImageId: null,
    backgroundImageOpacity: DEFAULT_BACKGROUND_IMAGE_OPACITY,
    responseSurfaceOpacity: DEFAULT_RESPONSE_SURFACE_OPACITY,
    visitedSurfaceOpacity: DEFAULT_VISITED_SURFACE_OPACITY,
  });
});

test("不正な色を既定色へ戻し、利用可能な16進色を6桁の小文字へ揃える", () => {
  const settings = normalizeThemeSettings({
    customColorsEnabled: true,
    customPalettes: {
      light: {
        background: "red",
        surface: " #AbC ",
        text: "#123456",
        secondaryText: "#abcd",
        link: 123,
      },
      dark: null,
    },
  });

  assert.equal(settings.customColorsEnabled, true);
  assert.deepEqual(settings.customPalettes.light, {
    background: DEFAULT_THEME_PALETTES.light.background,
    surface: "#aabbcc",
    text: "#123456",
    secondaryText: DEFAULT_THEME_PALETTES.light.secondaryText,
    link: DEFAULT_THEME_PALETTES.light.link,
  });
  assert.deepEqual(settings.customPalettes.dark, DEFAULT_THEME_PALETTES.dark);
});

test("背景画像の濃さを0から1へ補正し、有限数でなければ既定値へ戻す", () => {
  assert.equal(normalizeThemeSettings({ backgroundImageOpacity: -0.1 }).backgroundImageOpacity, 0);
  assert.equal(normalizeThemeSettings({ backgroundImageOpacity: 1.1 }).backgroundImageOpacity, 1);
  assert.equal(normalizeThemeSettings({ backgroundImageOpacity: 0.346 }).backgroundImageOpacity, 0.35);
  assert.equal(
    normalizeThemeSettings({ backgroundImageOpacity: Number.NaN }).backgroundImageOpacity,
    DEFAULT_BACKGROUND_IMAGE_OPACITY,
  );
  assert.equal(
    normalizeThemeSettings({ backgroundImageOpacity: Number.POSITIVE_INFINITY }).backgroundImageOpacity,
    DEFAULT_BACKGROUND_IMAGE_OPACITY,
  );
});

test("レス・既読背景の不透明度を0から1へ補正し、旧設定には既定値を補完する", () => {
  const normalized = normalizeThemeSettings({ responseSurfaceOpacity: -0.1, visitedSurfaceOpacity: 1.1 });
  assert.equal(normalized.responseSurfaceOpacity, 0);
  assert.equal(normalized.visitedSurfaceOpacity, 1);
  assert.equal(
    normalizeThemeSettings({ responseSurfaceOpacity: Number.NaN }).responseSurfaceOpacity,
    DEFAULT_RESPONSE_SURFACE_OPACITY,
  );
  assert.equal(normalizeThemeSettings({}).visitedSurfaceOpacity, DEFAULT_VISITED_SURFACE_OPACITY);
});

test("背景画像は安全な識別子だけを保持する", () => {
  assert.equal(normalizeThemeSettings({ backgroundImageId: " theme-bg_1.webp " }).backgroundImageId, "theme-bg_1.webp");
  assert.equal(normalizeThemeSettings({ backgroundImageId: "../theme.png" }).backgroundImageId, null);
  assert.equal(normalizeThemeSettings({ backgroundImageId: "theme/background.png" }).backgroundImageId, null);
});

test("可搬テーマ設定は色と濃さを保ち、端末固有の背景画像識別子だけを除外する", () => {
  const settings = normalizeThemeSettings({
    mode: "light",
    outerMode: "dark",
    customColorsEnabled: true,
    customPalettes: {
      light: { ...DEFAULT_THEME_PALETTES.light, background: "#123456" },
      dark: { ...DEFAULT_THEME_PALETTES.dark, text: "#abcdef" },
    },
    backgroundImageId: "theme-bg.webp",
    backgroundImageOpacity: 0.42,
    responseSurfaceOpacity: 0.65,
    visitedSurfaceOpacity: 0.55,
  });

  const portable = createPortableThemeSettings(settings);

  assert.equal(portable.backgroundImageId, null);
  assert.equal(portable.backgroundImageOpacity, 0.42);
  assert.equal(portable.responseSurfaceOpacity, 0.65);
  assert.equal(portable.visitedSurfaceOpacity, 0.55);
  assert.deepEqual(portable.customPalettes, settings.customPalettes);
  assert.equal(settings.backgroundImageId, "theme-bg.webp");
});

test("16進色へ指定した濃さをReact Native互換色として付与する", () => {
  assert.equal(withColorOpacity("#abc", 0.346), "rgba(170, 187, 204, 0.35)");
  assert.equal(withColorOpacity("#123456", 1), "#123456");
  assert.equal(withColorOpacity("invalid", -1), "rgba(0, 0, 0, 0)");
});

test("状態面は背景画像の表示中だけ半透明にし、通常表示では指定色をそのまま保つ", () => {
  assert.equal(resolveThemeStateSurfaceColor("#eff6ff", false), "#eff6ff");
  assert.equal(resolveThemeStateSurfaceColor("#eff6ff", true), "rgba(239, 246, 255, 0.72)");
  assert.equal(resolveThemeStateSurfaceColor("#172554", false), "#172554");
  assert.equal(resolveThemeStateSurfaceColor("#172554", true), "rgba(23, 37, 84, 0.72)");
  assert.equal(resolveThemeStateSurfaceColor("#172554", true, 0.35), "rgba(23, 37, 84, 0.35)");
});

test("背景画像は保存参照と表示URIがあり、濃さが0%より大きい場合だけ表示する", () => {
  const settings = normalizeThemeSettings({ backgroundImageId: "theme-bg.webp", backgroundImageOpacity: 0.35 });
  assert.equal(isThemeBackgroundImageVisible(settings, "file:///theme-bg.webp"), true);
  assert.equal(
    isThemeBackgroundImageVisible({ ...settings, backgroundImageOpacity: 0 }, "file:///theme-bg.webp"),
    false,
  );
  assert.equal(isThemeBackgroundImageVisible(settings, null), false);
  assert.equal(isThemeBackgroundImageVisible({ ...settings, backgroundImageId: null }, "file:///theme-bg.webp"), false);
});

test("フルスクリーンは明示した真偽値だけを受け付け、バックアップに保持する", () => {
  for (const value of [undefined, null, "true", 1, false]) {
    assert.equal(normalizeThemeSettings({ fullscreenEnabled: value }).fullscreenEnabled, false);
  }
  const settings = normalizeThemeSettings({ fullscreenEnabled: true });
  assert.equal(settings.fullscreenEnabled, true);
  assert.equal(createPortableThemeSettings(settings).fullscreenEnabled, true);
});

test("画面の向きは旧設定・不正値で縦固定となり、明示した横固定と自動を保持する", () => {
  for (const value of [undefined, null, false, "invalid", "portrait"]) {
    assert.equal(normalizeThemeSettings({ screenOrientation: value }).screenOrientation, "portrait");
  }
  for (const value of ["landscape", "automatic"]) {
    const normalized = normalizeThemeSettings({ screenOrientation: value });
    assert.equal(normalized.screenOrientation, value);
    assert.equal(createPortableThemeSettings(normalized).screenOrientation, value);
  }
});

test("横画面のフッター位置は右が既定で、左・右・下をバックアップにも保持する", () => {
  assert.equal(normalizeThemeSettings({ landscapeFooterPosition: "invalid" }).landscapeFooterPosition, "right");
  for (const position of ["left", "right", "bottom"]) {
    const normalized = normalizeThemeSettings({ landscapeFooterPosition: position });
    assert.equal(normalized.landscapeFooterPosition, position);
    assert.equal(createPortableThemeSettings(normalized).landscapeFooterPosition, position);
  }
});

test("横画面ボタン高は旧設定を48に補完し、36〜96の2刻みへ補正する", () => {
  for (const key of ["landscapeHeaderButtonHeight", "landscapeFooterButtonHeight"]) {
    for (const value of [undefined, null, "64", Number.NaN, Infinity]) {
      assert.equal(normalizeThemeSettings({ [key]: value })[key], 48);
    }
    for (const [value, expected] of [
      [0, 36],
      [36, 36],
      [49, 50],
      [64, 64],
      [200, 96],
    ]) {
      const settings = normalizeThemeSettings({ [key]: value });
      assert.equal(settings[key], expected);
      assert.equal(createPortableThemeSettings(settings)[key], expected);
      assert.equal(normalizeThemeSettings(JSON.parse(JSON.stringify(settings)))[key], expected);
    }
  }
});
