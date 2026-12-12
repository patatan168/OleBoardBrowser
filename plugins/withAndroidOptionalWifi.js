const { withAndroidManifest } = require("@expo/config-plugins");

/**
 * Wi-Fi状態の取得権限によってGoogle PlayがWi-Fi搭載を必須と推定しないようにする。
 * @param {import("@expo/config-plugins").ExpoConfig} config Expoアプリ設定。
 * @returns {import("@expo/config-plugins").ExpoConfig} Wi-Fiを任意にするAndroid用modを追加した設定。
 */
function withAndroidOptionalWifi(config) {
  return withAndroidManifest(config, (modConfig) => {
    const manifest = modConfig.modResults.manifest;
    const wifiFeatureName = "android.hardware.wifi";
    manifest["uses-feature"] ??= [];
    const features = manifest["uses-feature"];
    const wifiFeature = features.find((feature) => feature.$["android:name"] === wifiFeatureName);

    if (wifiFeature) {
      wifiFeature.$["android:required"] = "false";
    } else {
      features.push({ $: { "android:name": wifiFeatureName, "android:required": "false" } });
    }

    return modConfig;
  });
}

module.exports = withAndroidOptionalWifi;
