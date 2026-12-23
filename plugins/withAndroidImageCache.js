/** SDK標準の画像キャッシュ設定へ保存済み容量を組み込み、修復とローダー登録を維持する。 */
const { withDangerousMod, withProjectBuildGradle } = require("@expo/config-plugins");
const { rm } = require("node:fs/promises");
const path = require("node:path");
const { prepareAndroidImageRenderingSources } = require("./androidImageRenderingSources");
const { configureAndroidImageCacheGradle, removeLegacyGlideConfiguration } = require("./androidImageCacheGradle");
const {
  prepareAndroidImageCacheSources,
  verifyNativeMediaCachePolicy,
  configureAndroidImageCacheGlideModule,
} = require("./androidImageCacheSources");
const { prepareAndroidVideoHttpPolicy } = require("./androidVideoHttpPolicy");
const { policy } = require("./mediaCachePolicy");

/**
 * prebuild時にSDK標準モジュールを設定する。expo-imageとexpo-videoはpackage.jsonでソースビルドを指定する。
 * @param {import("@expo/config-plugins").ExpoConfig} config Expoアプリ設定。
 * @returns {import("@expo/config-plugins").ExpoConfig} Android用modを追加した設定。
 */
function withAndroidImageCache(config) {
  const cleaned = withProjectBuildGradle(config, (modConfig) => {
    modConfig.modResults.contents = configureAndroidImageCacheGradle(modConfig.modResults.contents);
    return modConfig;
  });
  return withDangerousMod(cleaned, [
    "android",
    async (modConfig) => {
      const packageName = modConfig.android?.package;
      if (!packageName) throw new Error("Androidパッケージ名が設定されていません");
      const androidRoot = modConfig.modRequest.platformProjectRoot;
      await rm(
        path.join(androidRoot, "app", "src", "main", "java", ...packageName.split("."), "OleImageCacheGlideModule.kt"),
        { force: true },
      );
      await Promise.all(
        ["ole-image-cache", "ole-video"].map((name) =>
          rm(path.join(androidRoot, name), { recursive: true, force: true }),
        ),
      );
      const imagePackage = require.resolve("expo-image/package.json", { paths: [modConfig.modRequest.projectRoot] });
      const modulePath = path.join(
        path.dirname(imagePackage),
        "android/src/main/java/expo/modules/image/ExpoImageAppGlideModule.kt",
      );
      await verifyNativeMediaCachePolicy(
        path.join(
          modConfig.modRequest.projectRoot,
          "modules/android-animated-image/android/src/main/java/expo/modules/androidanimatedimage/MediaCachePolicy.generated.kt",
        ),
      );
      const outputDirectory = path.join(androidRoot, "ole-image-cache");
      await Promise.all([
        prepareAndroidVideoHttpPolicy(modConfig.modRequest.projectRoot, androidRoot),
        prepareAndroidImageCacheSources(modulePath, outputDirectory),
        prepareAndroidImageRenderingSources(path.dirname(modulePath), outputDirectory),
      ]);
      return modConfig;
    },
  ]);
}

module.exports = withAndroidImageCache;
module.exports.ANDROID_IMAGE_CACHE_CAPACITY_MB = policy.caches.imageMb.defaultMb;
module.exports.removeLegacyGlideConfiguration = removeLegacyGlideConfiguration;
module.exports.configureAndroidImageCacheGlideModule = configureAndroidImageCacheGlideModule;
