const { withGradleProperties } = require("@expo/config-plugins");

const ANDROID_ASYNC_STORAGE_SIZE_MB = 48;
const ASYNC_STORAGE_SIZE_PROPERTY = "AsyncStorage_db_size_in_MB";

/**
 * Gradleプロパティを重複させず指定値へ更新する。
 * @param {import("@expo/config-plugins/build/android/Properties").PropertiesItem[]} properties 現在の設定一覧。
 * @param {string} key 更新するプロパティ名。
 * @param {string} value 保存する値。
 * @returns {import("@expo/config-plugins/build/android/Properties").PropertiesItem[]} 更新後の設定一覧。
 */
function setGradleProperty(properties, key, value) {
  const current = properties.find((property) => property.type === "property" && property.key === key);
  if (current?.type === "property") current.value = value;
  else properties.push({ type: "property", key, value });
  return properties;
}

/**
 * DATキャッシュと他の保存データが共有する、AndroidのAsyncStorageデータベースの容量上限を設定する。
 * @param {import("@expo/config-plugins").ExpoConfig} config Expoアプリ設定。
 * @returns {import("@expo/config-plugins").ExpoConfig} Android用modを追加した設定。
 */
function withAndroidAsyncStorageSize(config) {
  return withGradleProperties(config, (modConfig) => {
    modConfig.modResults = setGradleProperty(
      modConfig.modResults,
      ASYNC_STORAGE_SIZE_PROPERTY,
      String(ANDROID_ASYNC_STORAGE_SIZE_MB),
    );
    return modConfig;
  });
}

module.exports = withAndroidAsyncStorageSize;
module.exports.ANDROID_ASYNC_STORAGE_SIZE_MB = ANDROID_ASYNC_STORAGE_SIZE_MB;
module.exports.ASYNC_STORAGE_SIZE_PROPERTY = ASYNC_STORAGE_SIZE_PROPERTY;
module.exports.setGradleProperty = setGradleProperty;
