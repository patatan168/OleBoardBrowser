const { withAppBuildGradle, withGradleProperties } = require("@expo/config-plugins");

/**
 * Releaseの標準ProGuardルールを最適化対応版へ切り替える。
 * @param {string} source app/build.gradleの内容。
 * @returns {string} 再適用しても変化しないGradleソース。
 * @throws Expoテンプレートから標準ルールを特定できない場合。
 */
function enableOptimizedProguardRules(source) {
  const standardRules = /getDefaultProguardFile\((['"])proguard-android(?:-optimize)?\.txt\1\)/gu;
  if (!standardRules.test(source)) throw new Error("R8の標準ProGuard設定を特定できません");
  return source.replace(standardRules, 'getDefaultProguardFile("proguard-android-optimize.txt")');
}

/**
 * Expo再生成時にR8のコード最適化と統合リソース削減を有効にする。
 * @param {import("@expo/config-plugins").ExpoConfig} config Expoアプリ設定。
 * @returns {import("@expo/config-plugins").ExpoConfig} Android用modを追加した設定。
 */
function withAndroidR8Optimization(config) {
  config = withGradleProperties(config, (modConfig) => {
    const key = "android.r8.optimizedResourceShrinking";
    modConfig.modResults = modConfig.modResults.filter((item) => item.type !== "property" || item.key !== key);
    modConfig.modResults.push({ type: "property", key, value: "true" });
    return modConfig;
  });
  return withAppBuildGradle(config, (modConfig) => {
    if (modConfig.modResults.language !== "groovy") throw new Error("R8設定はGroovyのbuild.gradleが必要です");
    modConfig.modResults.contents = enableOptimizedProguardRules(modConfig.modResults.contents);
    return modConfig;
  });
}

module.exports = withAndroidR8Optimization;
module.exports.enableOptimizedProguardRules = enableOptimizedProguardRules;
