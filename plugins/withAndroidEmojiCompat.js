const { withAppBuildGradle, withMainApplication } = require("@expo/config-plugins");
const { mergeContents } = require("@expo/config-plugins/build/utils/generateCode");

const EMOJI2_BUNDLED_VERSION = "1.6.0";
const EMOJI2_BUNDLED_DEPENDENCY = `implementation("androidx.emoji2:emoji2-bundled:${EMOJI2_BUNDLED_VERSION}")`;

/**
 * Androidアプリの依存関係へ、プロバイダー非対応端末用のEmoji2同梱フォントを追加する。
 * @param {string} source app/build.gradleの内容。
 * @returns {string} 同じ処理を繰り返しても依存関係が重複しないGradleソース。
 */
function addEmojiCompatDependency(source) {
  return mergeContents({
    src: source,
    newSrc: `    ${EMOJI2_BUNDLED_DEPENDENCY}`,
    tag: "ole-android-emoji-compat-dependency",
    anchor: /^dependencies\s*\{\s*$/,
    offset: 1,
    comment: "//",
  }).contents;
}

/**
 * KotlinのMainApplicationへ、端末優先のEmojiCompat初期化を追加する。
 * @param {string} source MainApplication.ktの内容。
 * @returns {string} ダウンロードフォントを優先し、利用不能時だけ同梱フォントを使うソース。
 */
function addKotlinEmojiCompatInitialization(source) {
  const withImports = mergeContents({
    src: source,
    newSrc: [
      "import androidx.emoji2.bundled.BundledEmojiCompatConfig",
      "import androidx.emoji2.text.DefaultEmojiCompatConfig",
      "import androidx.emoji2.text.EmojiCompat",
    ].join("\n"),
    tag: "ole-android-emoji-compat-imports",
    anchor: /^package\s+.+$/,
    offset: 1,
    comment: "//",
  }).contents;

  return mergeContents({
    src: withImports,
    newSrc: [
      "    val emojiCompatConfig =",
      "      DefaultEmojiCompatConfig.create(this) ?: BundledEmojiCompatConfig(this) { command ->",
      '        Thread(command, "EmojiCompatBundledFont").start()',
      "      }",
      "    emojiCompatConfig.setReplaceAll(false)",
      "    EmojiCompat.init(emojiCompatConfig)",
    ].join("\n"),
    tag: "ole-android-emoji-compat-initialization",
    anchor: /^\s*super\.onCreate\(\)\s*$/,
    offset: 1,
    comment: "//",
  }).contents;
}

/**
 * JavaのMainApplicationへ、端末優先のEmojiCompat初期化を追加する。
 * @param {string} source MainApplication.javaの内容。
 * @returns {string} ダウンロードフォントを優先し、利用不能時だけ同梱フォントを使うソース。
 */
function addJavaEmojiCompatInitialization(source) {
  const withImports = mergeContents({
    src: source,
    newSrc: [
      "import androidx.emoji2.bundled.BundledEmojiCompatConfig;",
      "import androidx.emoji2.text.DefaultEmojiCompatConfig;",
      "import androidx.emoji2.text.EmojiCompat;",
    ].join("\n"),
    tag: "ole-android-emoji-compat-imports",
    anchor: /^package\s+.+;$/,
    offset: 1,
    comment: "//",
  }).contents;

  return mergeContents({
    src: withImports,
    newSrc: [
      "    EmojiCompat.Config emojiCompatConfig = DefaultEmojiCompatConfig.create(this);",
      "    if (emojiCompatConfig == null) {",
      "      emojiCompatConfig = new BundledEmojiCompatConfig(",
      '          this, command -> new Thread(command, "EmojiCompatBundledFont").start());',
      "    }",
      "    emojiCompatConfig.setReplaceAll(false);",
      "    EmojiCompat.init(emojiCompatConfig);",
    ].join("\n"),
    tag: "ole-android-emoji-compat-initialization",
    anchor: /^\s*super\.onCreate\(\);\s*$/,
    offset: 1,
    comment: "//",
  }).contents;
}

/**
 * 生成されたMainApplicationの言語に合わせてEmojiCompat初期化を追加する。
 * @param {string} source MainApplicationの内容。
 * @param {"java" | "kt" | "kotlin"} language Expoが判定したソース言語。
 * @returns {string} EmojiCompat初期化を含むMainApplication。
 */
function addEmojiCompatInitialization(source, language) {
  if (language === "java") return addJavaEmojiCompatInitialization(source);
  if (language === "kt" || language === "kotlin") return addKotlinEmojiCompatInitialization(source);
  throw new Error(`未対応のMainApplication言語です: ${language}`);
}

/**
 * Expo prebuild時に、端末フォントを優先するAndroid EmojiCompatのフォールバック構成を生成する。
 * @param {import("@expo/config-plugins").ExpoConfig} config Expoアプリ設定。
 * @returns {import("@expo/config-plugins").ExpoConfig} Android用modを追加した設定。
 */
function withAndroidEmojiCompat(config) {
  const withDependency = withAppBuildGradle(config, (modConfig) => {
    modConfig.modResults.contents = addEmojiCompatDependency(modConfig.modResults.contents);
    return modConfig;
  });

  return withMainApplication(withDependency, (modConfig) => {
    modConfig.modResults.contents = addEmojiCompatInitialization(
      modConfig.modResults.contents,
      modConfig.modResults.language,
    );
    return modConfig;
  });
}

module.exports = withAndroidEmojiCompat;
module.exports.EMOJI2_BUNDLED_DEPENDENCY = EMOJI2_BUNDLED_DEPENDENCY;
module.exports.addEmojiCompatDependency = addEmojiCompatDependency;
module.exports.addEmojiCompatInitialization = addEmojiCompatInitialization;
