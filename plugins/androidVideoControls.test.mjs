/** 使用中のexpo-videoでネイティブ操作欄のイベントと状態を接続できることを確認する。 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import controls from "./androidVideoControls.js";

const root = new URL("../node_modules/expo-video/android/src/main/java/expo/modules/video/", import.meta.url);
const view = await readFile(new URL("VideoView.kt", root), "utf8");
const moduleSource = await readFile(new URL("VideoModule.kt", root), "utf8");

test("動画ビューの全画面操作をイベントと状態プロパティで接続する", () => {
  const configured = controls.configureVideoControls(view, moduleSource);
  assert.match(configured.view, /val onViewerFullscreenPress by EventDispatcher<Unit>\(\)/);
  assert.match(configured.moduleSource, /"onViewerFullscreenPress"/);
  assert.match(configured.moduleSource, /Prop\("viewerFullscreen"\)/);
  assert.match(configured.moduleSource, /setFullscreenButtonClickListener \{ view.onViewerFullscreenPress\(Unit\) \}/);
  assert.match(configured.moduleSource, /setFullscreenButtonState\(fullscreen\)/);
});

test("SDKのイベント定義に欠落や重複がある場合は生成を止める", () => {
  for (const invalid of ["", view + view])
    assert.throws(() => controls.configureVideoControls(invalid, moduleSource), /特定できません/);
  for (const invalid of ["", moduleSource + moduleSource])
    assert.throws(() => controls.configureVideoControls(view, invalid), /特定できません/);
});
