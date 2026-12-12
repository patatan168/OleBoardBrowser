import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { DARK_THREAD_POPUP_SURFACE_COLOR } from "./contrastColors.ts";
import { FEEDBACK_COLORS } from "./feedbackColors.ts";

const interactionSettingsSource = await readFile(
  new URL("../functions/settings/interactionSettings.ts", import.meta.url),
  "utf8",
);

/** sRGB色の相対輝度を計算する。 */
function getRelativeLuminance(hex) {
  const channels = hex
    .slice(1)
    .match(/../gu)
    .map((value) => Number.parseInt(value, 16) / 255)
    .map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

/** 二色間のWCAGコントラスト比を返す。 */
function getContrastRatio(first, second) {
  const luminances = [getRelativeLuminance(first), getRelativeLuminance(second)].sort((a, b) => b - a);
  return (luminances[0] + 0.05) / (luminances[1] + 0.05);
}

test("ダーク用フィードバック文字色は主要な暗色面で4.5対1以上を保つ", () => {
  for (const foreground of Object.values(FEEDBACK_COLORS.dark)) {
    for (const background of ["#0b0f16", "#151a23", "#171c26", "#202631"]) {
      assert.ok(getContrastRatio(foreground, background) >= 4.5, `${foreground} on ${background}`);
    }
  }
});

test("ライト用検索マーカーだけを白いレス面から浮かせ、本文文字を読みやすく保つ", () => {
  const paletteSource = interactionSettingsSource.slice(
    interactionSettingsSource.indexOf("const LIGHT_SEARCH_HIGHLIGHT_COLORS"),
    interactionSettingsSource.indexOf("export const DARK_RESPONSE_HIGHLIGHT_COLORS"),
  );
  const backgrounds = [...paletteSource.matchAll(/backgroundColor: "(#[0-9a-f]{6})"/gu)].map((match) => match[1]);

  assert.equal(backgrounds.length, 5);
  for (const background of backgrounds) {
    assert.ok(getContrastRatio(background, "#ffffff") >= 1.2, `${background} on response surface`);
    assert.ok(getContrastRatio("#1e293b", background) >= 4.5, `text on ${background}`);
  }
});

test("ダーク用レス強調色は通常面とポップアップ面のどちらでも判別できる", () => {
  const paletteStart = interactionSettingsSource.indexOf("export const DARK_RESPONSE_HIGHLIGHT_COLORS");
  const paletteSource = interactionSettingsSource.slice(
    paletteStart,
    interactionSettingsSource.indexOf("] as const satisfies readonly ResponseHighlightPalette[]", paletteStart),
  );
  const backgrounds = [...paletteSource.matchAll(/backgroundColor: "(#[0-9a-f]{6})"/gu)].map((match) => match[1]);

  assert.equal(backgrounds.length, 5);
  assert.ok(getContrastRatio(DARK_THREAD_POPUP_SURFACE_COLOR, "#151a23") >= 1.15);
  for (const background of backgrounds) {
    assert.ok(getContrastRatio(background, "#151a23") >= 1.5, `${background} on thread surface`);
    assert.ok(getContrastRatio(background, DARK_THREAD_POPUP_SURFACE_COLOR) >= 1.3, `${background} on popup surface`);
    assert.ok(getContrastRatio("#f1f5f9", background) >= 4.5, `text on ${background}`);
  }
});

test("ダーク用検索マーカーは中間調整せず、ポップアップ面でも明瞭に保つ", () => {
  const paletteStart = interactionSettingsSource.indexOf("const DARK_SEARCH_HIGHLIGHT_COLORS");
  const paletteSource = interactionSettingsSource.slice(
    paletteStart,
    interactionSettingsSource.indexOf("] as const satisfies readonly ResponseHighlightPalette[]", paletteStart),
  );
  const backgrounds = [...paletteSource.matchAll(/backgroundColor: "(#[0-9a-f]{6})"/gu)].map((match) => match[1]);

  assert.equal(backgrounds.length, 5);
  for (const background of backgrounds) {
    assert.ok(getContrastRatio(background, DARK_THREAD_POPUP_SURFACE_COLOR) >= 1.5, `${background} on popup surface`);
    assert.ok(getContrastRatio("#f1f5f9", background) >= 4.5, `text on ${background}`);
  }
});
