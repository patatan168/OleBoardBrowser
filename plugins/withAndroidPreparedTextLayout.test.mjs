/** 起動コード生成の順序・再実行・不明な入力に対する拒否を検証する。Native動作は実機で確認する。 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { addEmojiCompatInitialization } from "./withAndroidEmojiCompat.js";
import plugin from "./withAndroidPreparedTextLayout.js";

for (const newline of ["\n", "\r\n"]) {
  test(`文字組版再利用の設定をネイティブ読込後・Expo初期化前へ一度だけ追加する ${JSON.stringify(newline)}`, () => {
    const source = [
      "package com.example.app",
      "class MainApplication {",
      "  fun packages() =",
      "    PackageList(this).packages.apply {",
      "    }",
      "  override fun onCreate() {",
      "    super.onCreate()",
      "    loadReactNative(this)",
      "    ApplicationLifecycleDispatcher.onApplicationCreate(this)",
      "  }",
      "}",
      "",
    ].join(newline);
    const previous = source.replace(
      "    loadReactNative(this)",
      [
        "    // @generated begin ole-prepared-text-emoji-load - expo prebuild (DO NOT MODIFY) sync-old",
        "    EmojiPreparedTextPackage.startEmojiLoad()",
        "    // @generated end ole-prepared-text-emoji-load",
        "    loadReactNative(this)",
      ].join(newline),
    );
    const first = plugin.addPreparedTextLayoutPolicy(source, "kt");
    assert.equal(plugin.addPreparedTextLayoutPolicy(previous, "kt"), first);
    const second = plugin.addPreparedTextLayoutPolicy(first, "kotlin");
    assert.equal(second, first);
    assert.ok(
      first.indexOf("PackageList(this).packages.apply") < first.indexOf("EmojiPreparedTextPackage.install(this)"),
    );
    const app = addEmojiCompatInitialization(first, "kt");
    assert.match(app, /EmojiCompat\.init\(emojiCompatConfig\)[\s\S]*loadReactNative\(this\)/);
    assert.ok(app.includes("override fun enablePreparedTextLayout() = EmojiPreparedTextPackage.isReady()"));
    assert.ok(first.indexOf("loadReactNative(this)") < first.indexOf("val preparedTextDefaults"));
    assert.ok(
      first.indexOf("val preparedTextDefaults") <
        first.indexOf("ApplicationLifecycleDispatcher.onApplicationCreate(this)"),
    );
    assert.equal((first.match(/override fun enablePreparedTextLayout\(\)/g) ?? []).length, 1);
    assert.ok(first.includes("EmojiPreparedTextPackage.isReady()"));
    assert.ok(first.includes("override fun enableViewRecycling() = enablePreparedTextLayout()"));
    for (const view of ["Text", "View", "Image", "ScrollView"]) {
      assert.ok(first.includes(`override fun enableViewRecyclingFor${view}() = false`));
    }
  });
}

test("起動順序や言語が不明なソースには設定しない", () => {
  assert.throws(() => plugin.addPreparedTextLayoutPolicy("package app\nclass App {}", "kt"), /一意に特定/);
  assert.throws(
    () => plugin.addPreparedTextLayoutPolicy("package app\nloadReactNative(this)\nloadReactNative(this)", "kt"),
    /一意に特定/,
  );
  assert.throws(
    () => plugin.addPreparedTextLayoutPolicy("package app\nloadReactNative(this)", "kt"),
    /Reactパッケージ/,
  );
  assert.throws(() => plugin.addPreparedTextLayoutPolicy("package app;", "java"), /未対応/);
});

test("Gradleの文字View初期化を再生成しても同じ位置へ一度だけ追加する", async () => {
  const fragment = await readFile(new URL("./androidPreparedTextRecycler.gradle", import.meta.url), "utf8");
  const source = "buildscript {\n}\nallprojects {\n}\n";
  const first = plugin.addPreparedTextRecyclerReset(source, fragment);
  assert.equal(plugin.addPreparedTextRecyclerReset(first, fragment), first);
  assert.ok(first.indexOf("import com.android.build.api.instrumentation") < first.indexOf("buildscript"));
  assert.ok(first.indexOf("OlePreparedTextRecyclerResetFactory") < first.indexOf("allprojects"));
  assert.ok(first.includes("PreparedLayoutTextView"));
  assert.ok(first.includes("setContentDescription"));
});
