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
} = require("./withAndroidEmojiCompat.js");

test("AndroidのEmoji2依存関係を一度だけ追加する", () => {
  assert.equal(EMOJI2_BUNDLED_DEPENDENCY, 'implementation("androidx.emoji2:emoji2-bundled:1.6.0")');
  const source = 'android {\n}\n\ndependencies {\n    implementation("example:library:1.0")\n}\n';
  const once = addEmojiCompatDependency(source);
  const twice = addEmojiCompatDependency(once);

  assert.equal(once, twice);
  assert.equal(
    once.match(new RegExp(EMOJI2_BUNDLED_DEPENDENCY.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"))?.length,
    1,
  );
});

test("Kotlinではダウンロードフォントを優先し、端末対応絵文字を置換しない", () => {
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
  assert.match(once, /DefaultEmojiCompatConfig\.create\(this\) \?: BundledEmojiCompatConfig\(this\) \{ command ->/);
  assert.match(once, /Thread\(command, "EmojiCompatBundledFont"\)\.start\(\)/);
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

  assert.match(result, /EmojiCompat\.Config emojiCompatConfig = DefaultEmojiCompatConfig\.create\(this\);/);
  assert.match(result, /emojiCompatConfig = new BundledEmojiCompatConfig\(/);
  assert.match(result, /command -> new Thread\(command, "EmojiCompatBundledFont"\)\.start\(\)/);
  assert.match(result, /emojiCompatConfig\.setReplaceAll\(false\);/);
});

test("Expo設定がAndroid EmojiCompatプラグインを読み込む", async () => {
  const appConfig = JSON.parse(await readFile(new URL("../app.json", import.meta.url), "utf8"));
  assert.ok(appConfig.expo.plugins.includes("./plugins/withAndroidEmojiCompat"));
});
