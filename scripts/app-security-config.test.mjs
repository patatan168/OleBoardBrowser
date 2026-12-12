/** 配布用設定・権限・同梱起動と、Androidキャッシュの再生成条件を検証する。 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { fileURLToPath } from "node:url";
import r8Optimization from "../plugins/withAndroidR8Optimization.js";

const appConfig = JSON.parse(await readFile(new URL("../app.json", import.meta.url), "utf8")).expo;
const easConfig = JSON.parse(await readFile(new URL("../eas.json", import.meta.url), "utf8"));
const imagePickerPlugin = appConfig.plugins.find(
  (plugin) => Array.isArray(plugin) && plugin[0] === "expo-image-picker",
);
const buildPropertiesPlugin = appConfig.plugins.find(
  (plugin) => Array.isArray(plugin) && plugin[0] === "expo-build-properties",
);

test("製品表示名を変更しても既存EASプロジェクトとAndroid更新識別子を維持する", () => {
  assert.equal(appConfig.name, "Ole Board Browser");
  assert.equal(appConfig.slug, "ore-borad-browser");
  assert.equal(appConfig.scheme, "oreboradbrowser");
  assert.equal(appConfig.android.package, "com.patatan168.oreboardbrowser");
  assert.equal(appConfig.ios.bundleIdentifier, undefined);
});

test("端末バックアップを無効にし、利用者が登録するHTTP掲示板への通信を許可する", () => {
  assert.equal(appConfig.android.allowBackup, false);
  assert.equal(buildPropertiesPlugin[1].android.usesCleartextTraffic, true);
  assert.deepEqual(appConfig.ios.infoPlist.NSAppTransportSecurity, { NSAllowsArbitraryLoads: true });
});

test("背景画像選択の写真権限を説明し、不要なカメラとマイク権限を無効にする", () => {
  assert.ok(imagePickerPlugin);
  const imagePickerOptions = imagePickerPlugin[1];
  assert.match(imagePickerOptions.photosPermission, /背景/u);
  assert.equal(imagePickerOptions.cameraPermission, false);
  assert.equal(imagePickerOptions.microphonePermission, false);
});

test("AndroidのspecialUse常駐権限と不要なストレージ・画面オーバーレイ権限を除外する", () => {
  assert.deepEqual(appConfig.android.blockedPermissions, [
    "android.permission.FOREGROUND_SERVICE_SPECIAL_USE",
    "android.permission.READ_EXTERNAL_STORAGE",
    "android.permission.READ_MEDIA_VISUAL_USER_SELECTED",
    "android.permission.SYSTEM_ALERT_WINDOW",
    "android.permission.WRITE_EXTERNAL_STORAGE",
  ]);
});

test("Play提出用AABはローカル版管理とR8・リソース縮小を使用する", () => {
  assert.equal(easConfig.cli.version, undefined);
  assert.equal(easConfig.build.production.android.buildType, "app-bundle");
  assert.ok(buildPropertiesPlugin);
  assert.equal(buildPropertiesPlugin[1].android.enableMinifyInReleaseBuilds, true);
  assert.equal(buildPropertiesPlugin[1].android.enableShrinkResourcesInReleaseBuilds, true);
  assert.equal(buildPropertiesPlugin[1].android.extraProguardRules, "-repackageclasses ''");
  assert.ok(appConfig.plugins.includes("./plugins/withAndroidR8Optimization"));
});

test("R8標準ルールの切り替えは独自ルールを維持し、再生成時も重複しない", () => {
  for (const quote of ["'", '"']) {
    const source = `proguardFiles getDefaultProguardFile(${quote}proguard-android.txt${quote}), "proguard-rules.pro"`;
    const updated = r8Optimization.enableOptimizedProguardRules(source);
    assert.equal(
      updated,
      'proguardFiles getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro"',
    );
    assert.equal(r8Optimization.enableOptimizedProguardRules(updated), updated);
  }
  assert.throws(() => r8Optimization.enableOptimizedProguardRules("proguardFiles customRules"), /特定できません/u);
});

test("OTAの受信ライブラリ・配信先・runtime・チャンネルを持たない", async () => {
  const packageConfig = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  const lock = JSON.parse(await readFile(new URL("../package-lock.json", import.meta.url), "utf8"));
  assert.equal(packageConfig.dependencies["expo-updates"], undefined);
  assert.deepEqual(appConfig.updates, { enabled: false });
  assert.equal(appConfig.runtimeVersion, undefined);
  for (const profile of Object.values(easConfig.build)) assert.equal(profile.channel, undefined);
  for (const key of Object.keys(lock.packages))
    assert.ok(!/(?:^|\/)node_modules\/expo-updates(?:-interface)?$/u.test(key), key);
  assert.equal(easConfig.build.production.environment, "production");
  assert.equal(easConfig.build.preview.environment, "preview");
});

test("APKとAABの設定・計測フラグを区別してAndroidキャッシュを再生成する", async () => {
  const source = await readFile(new URL("./build-android-apk.sh", import.meta.url), "utf8");
  const fingerprintFunction = source.match(/^calculate_native_input_fingerprint\(\) \{[\s\S]*?^\}/m)?.[0];
  assert.ok(fingerprintFunction);
  const projectRoot = fileURLToPath(new URL("../", import.meta.url));
  const command = `${fingerprintFunction}\nproject_directory="$1"\nbuild_profile="$2"\ncalculate_native_input_fingerprint`;
  const preview = execFileSync("bash", ["-c", command, "test", projectRoot, "preview"], { encoding: "utf8" });
  const production = execFileSync("bash", ["-c", command, "test", projectRoot, "production"], { encoding: "utf8" });
  assert.match(preview.trim(), /^[a-f0-9]{64}$/);
  assert.match(production.trim(), /^[a-f0-9]{64}$/);
  assert.notEqual(preview, production);
  const traceEnabled = execFileSync("bash", ["-c", command, "test", projectRoot, "preview"], {
    encoding: "utf8",
    env: { ...process.env, EXPO_PUBLIC_THREAD_LAYOUT_TRACE: "1" },
  });
  const traceDisabled = execFileSync("bash", ["-c", command, "test", projectRoot, "preview"], {
    encoding: "utf8",
    env: { ...process.env, EXPO_PUBLIC_THREAD_LAYOUT_TRACE: "0" },
  });
  const traceUnset = execFileSync("bash", ["-c", command, "test", projectRoot, "preview"], {
    encoding: "utf8",
    env: { ...process.env, EXPO_PUBLIC_THREAD_LAYOUT_TRACE: "" },
  });
  assert.notEqual(traceEnabled, traceDisabled);
  assert.equal(traceDisabled, traceUnset);
});
