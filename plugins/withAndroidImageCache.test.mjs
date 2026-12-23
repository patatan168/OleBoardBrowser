/** SDK標準のGlide設定を使い、容量だけを書き換えるprebuild処理を確認する。 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const { ANDROID_IMAGE_CACHE_CAPACITY_MB, removeLegacyGlideConfiguration, configureAndroidImageCacheGlideModule } =
  require("./withAndroidImageCache.js");
const sdkSource = await readFile(
  new URL(
    "../node_modules/expo-image/android/src/main/java/expo/modules/image/ExpoImageAppGlideModule.kt",
    import.meta.url,
  ),
  "utf8",
);

test("SDK標準Glideモジュールの修復ラッパー・ログ設定を維持し、容量だけを300MBへ設定する", () => {
  assert.equal(ANDROID_IMAGE_CACHE_CAPACITY_MB, 300);
  const source = configureAndroidImageCacheGlideModule(sdkSource);
  assert.match(source, /class ExpoImageAppGlideModule : AppGlideModule/);
  assert.match(source, /ExpoImageDiskCache.Factory\(/);
  assert.match(source, /\.all\["imageMb"\]/);
  assert.match(source, /300L/);
  assert.match(source, /coerceIn\(200\.0, 8192\.0\)/);
  assert.match(source, /\.toLong\(\)/);
  assert.match(source, /builder.setLogLevel/);
});

test("prebuildの繰り返しでも重複せず、既定値を変更できる", () => {
  const source = configureAndroidImageCacheGlideModule(sdkSource);
  assert.equal(configureAndroidImageCacheGlideModule(source), source);
  const { policy } = require("./mediaCachePolicy");
  const changed = structuredClone(policy);
  changed.caches.imageMb.defaultMb = 600;
  const updated = configureAndroidImageCacheGlideModule(source, changed);
  assert.match(updated, /600L/);
  assert.equal(updated.match(/ole-image-cache-start/g)?.length, 1);
});

test("SDKの容量指定が変わっていた場合は、無反映のAPKを作らず検出する", () => {
  assert.throws(() => configureAndroidImageCacheGlideModule("class ChangedModule {}"), /特定できません/);
});

test("前構成の生成済みGradle設定を撤去し、無関係な設定を保持する", () => {
  const source = `// @generated begin ole-android-image-cache-glide-module - expo prebuild
ext.excludeAppGlideModule = true
// @generated end ole-android-image-cache-glide-module
buildscript { }
`;
  const cleaned = removeLegacyGlideConfiguration(source);
  assert.doesNotMatch(cleaned, /excludeAppGlideModule/);
  assert.match(cleaned, /buildscript \{ \}/);
  assert.equal(removeLegacyGlideConfiguration(cleaned), cleaned);
});

test("SDKのビルド済みAARへ戻らないよう、画像・動画モジュールをソースビルドにする", async () => {
  const config = JSON.parse(await readFile(new URL("../app.json", import.meta.url), "utf8"));
  const packages = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  assert.ok(config.expo.plugins.includes("./plugins/withAndroidImageCache"));
  assert.deepEqual(packages.expo.autolinking.android.buildFromSource, ["expo-image", "expo-video"]);
});
