const { withAndroidManifest } = require("@expo/config-plugins");

const THREAD_LAYOUT_TRACE_ENABLED = process.env.EXPO_PUBLIC_THREAD_LAYOUT_TRACE === "1";

/**
 * 診断APKだけをrun-asで読み出せるよう、Android Manifestへdebuggable属性を付ける。
 * @param {import("@expo/config-plugins").ExpoConfig} config Expoアプリ設定。
 * @returns {import("@expo/config-plugins").ExpoConfig} Android用modを追加した設定。
 */
function withAndroidLayoutTrace(config) {
  if (!THREAD_LAYOUT_TRACE_ENABLED) return config;
  return withAndroidManifest(config, (modConfig) => {
    const application = modConfig.modResults.manifest.application?.[0];
    if (!application) throw new Error("Android application要素が見つかりません");
    application.$["android:debuggable"] = "true";
    application.$["tools:ignore"] = "HardcodedDebugMode";
    return modConfig;
  });
}

module.exports = withAndroidLayoutTrace;
