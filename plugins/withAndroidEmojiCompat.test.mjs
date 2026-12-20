import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import test from "node:test";
import "./withAndroidImageCache.test.mjs";

const require = createRequire(import.meta.url);
const {
  EMOJI2_BUNDLED_DEPENDENCY,
  addEmojiCompatDependency,
  addEmojiCompatInitialization,
  disableEmojiCompatInitializer,
} = require("./withAndroidEmojiCompat.js");

test("AndroidのEmoji2依存関係を一度だけ追加する", () => {
  const { emoji2 } = require("./androidLibraries.json");
  assert.match(emoji2, /^androidx\.emoji2:emoji2-bundled:\d+\.\d+\.\d+$/);
  assert.equal(EMOJI2_BUNDLED_DEPENDENCY, `implementation("${emoji2}")`);
  const source = 'android {\n}\n\ndependencies {\n    implementation("example:library:1.0")\n}\n';
  const once = addEmojiCompatDependency(source);
  const twice = addEmojiCompatDependency(once);

  assert.equal(once, twice);
  assert.equal(
    once.match(new RegExp(EMOJI2_BUNDLED_DEPENDENCY.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"))?.length,
    1,
  );
});

test("Kotlinでは同梱フォントを使い、端末対応絵文字を置換しない", () => {
  const source = `package com.example.app

import android.app.Application

class MainApplication : Application() {
  override fun onCreate() {
    super.onCreate()
  }
}
`;
  const once = addEmojiCompatInitialization(source, "kt");
  const twice = addEmojiCompatInitialization(once, "kt");

  assert.equal(once, twice);
  assert.doesNotMatch(once, /DefaultEmojiCompatConfig/);
  assert.match(once, /BundledEmojiCompatConfig\(this\) \{ command ->/);
  assert.match(once, /Thread\(command, "EmojiCompatBundledFont"\)\.start\(\)/);
  assert.ok(once.includes("emojiCompatConfig.setUseAfterUpdatableSystemFonts(true)"));
  assert.match(once, /emojiCompatConfig\.setReplaceAll\(false\)/);
  assert.match(once, /EmojiCompat\.init\(emojiCompatConfig\)/);
});

test("JavaのMainApplicationでも同じ優先順位を生成する", () => {
  const source = `package com.example.app;

import android.app.Application;

public class MainApplication extends Application {
  @Override public void onCreate() {
    super.onCreate();
  }
}
`;
  const result = addEmojiCompatInitialization(source, "java");

  assert.doesNotMatch(result, /DefaultEmojiCompatConfig/);
  assert.match(result, /emojiCompatConfig = new BundledEmojiCompatConfig\(/);
  assert.match(result, /command -> new Thread\(command, "EmojiCompatBundledFont"\)\.start\(\)/);
  assert.ok(result.includes("emojiCompatConfig.setUseAfterUpdatableSystemFonts(true);"));
  assert.match(result, /emojiCompatConfig\.setReplaceAll\(false\);/);
});

test("Expo設定がAndroid EmojiCompatプラグインを読み込む", async () => {
  const appConfig = JSON.parse(await readFile(new URL("../app.json", import.meta.url), "utf8"));
  assert.ok(appConfig.expo.plugins.includes("./plugins/withAndroidEmojiCompat"));
});

test("自動初期化はEmojiCompatだけを除外し、既存のStartup設定を維持する", () => {
  const application = {};
  const xml = { manifest: { $: {}, application: [application] } };
  disableEmojiCompatInitializer(xml);
  const [startup] = application.provider;
  assert.equal(startup.$["android:authorities"], `\${applicationId}.androidx-startup`);
  const other = { $: { "android:name": "example.OtherInitializer" } };
  startup["meta-data"].push(other);
  disableEmojiCompatInitializer(xml);
  assert.equal(application.provider.length, 1);
  assert.deepEqual(startup["meta-data"], [
    other,
    { $: { "android:name": "androidx.emoji2.text.EmojiCompatInitializer", "tools:node": "remove" } },
  ]);
});
