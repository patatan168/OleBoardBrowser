/** OS別の表示設定と任意ハードウェアの宣言を、Expoの生成形式で確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import resources from "./withAndroidPlatformResources.js";

test("モデルを非圧縮にし、再生成でも既存の非圧縮設定を維持する", () => {
  const gradle = 'android { androidResources { noCompress.add("tflite") } }';
  const result = resources.storeOrtAssets(gradle);
  assert.equal(result, `${gradle}\nandroid.androidResources.noCompress.add("ort")\n`);
  assert.equal(resources.storeOrtAssets(result), result);
});

test("Wi-Fiとカメラは任意とし、既存の権限除外と他の機能は維持する", () => {
  const manifest = {
    "uses-permission": [{ $: { "android:name": "android.permission.CAMERA", "tools:node": "remove" } }],
    "uses-feature": [{ $: { "android:name": "android.hardware.wifi", "android:required": "true" } }],
  };
  resources.setOptionalHardware(manifest);
  resources.setOptionalHardware(manifest);
  assert.deepEqual(
    manifest["uses-feature"].map((feature) => feature.$),
    [
      { "android:name": "android.hardware.wifi", "android:required": "false" },
      { "android:name": "android.hardware.camera", "android:required": "false" },
    ],
  );
  assert.equal(manifest["uses-permission"][0].$["tools:node"], "remove");
});

test("起動画面はAPI 33から動作を指定し、API 35のテーマだけバー色を指定しない", () => {
  const logo = { $: { name: "windowSplashScreenAnimatedIcon" }, _: "@drawable/splashscreen_logo" };
  const behavior = { $: { name: "android:windowSplashScreenBehavior" }, _: "icon_preferred" };
  const color = { $: { name: "colorPrimary" }, _: "@color/colorPrimary" };
  const splash = { $: { name: "Theme.App.SplashScreen" }, item: [logo, behavior] };
  const app = {
    $: { name: "AppTheme", parent: "Theme.AppCompat.DayNight.NoActionBar" },
    item: [color, { $: { name: "android:statusBarColor" } }, { $: { name: "android:navigationBarColor" } }],
  };
  const result = resources.splitAndroidStyles([app, splash]);
  assert.deepEqual(splash.item, [logo]);
  assert.deepEqual(result["values-v33"].item, [logo, behavior]);
  assert.equal(app.item.length, 3);
  assert.deepEqual(result["values-v35"], { $: app.$, item: [color] });
});

test("Androidの全テーマでExpo標準の入力下線だけを外し、独自の背景は維持する", () => {
  for (const [value, expected] of [
    ["@drawable/rn_edit_text_material", "@drawable/ole_edit_text"],
    ["@drawable/custom_input", "@drawable/custom_input"],
  ]) {
    const splash = { $: { name: "Theme.App.SplashScreen" }, item: [] };
    const app = { $: { name: "AppTheme" }, item: [{ $: { name: "android:editTextBackground" }, _: value }] };
    const result = resources.splitAndroidStyles([app, splash]);
    assert.equal(app.item[0]._, expected);
    assert.equal(result["values-v35"].item[0]._, expected);
  }
});
