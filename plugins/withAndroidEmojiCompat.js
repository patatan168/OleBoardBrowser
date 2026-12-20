const { withAndroidManifest, withAppBuildGradle, withMainApplication } = require("@expo/config-plugins");
const { mergeContents } = require("@expo/config-plugins/build/utils/generateCode");

const { emoji2 } = require("./androidLibraries.json");
const EMOJI2_BUNDLED_DEPENDENCY = `implementation("${emoji2}")`;

/**
 * Androidアプリの依存関係へ、Emoji2同梱フォントを追加する。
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
 * @returns {string} 端末にない絵文字を同梱フォントで補うソース。
 */
function addKotlinEmojiCompatInitialization(source) {
  const withImports = mergeContents({
    src: source,
    newSrc: ["import androidx.emoji2.bundled.BundledEmojiCompatConfig", "import androidx.emoji2.text.EmojiCompat"].join(
      "\n",
    ),
    tag: "ole-android-emoji-compat-imports",
    anchor: /^package\s+.+$/,
    offset: 1,
    comment: "//",
  }).contents;

  return mergeContents({
    src: withImports,
    newSrc: [
      "    val emojiCompatConfig =",
      "      BundledEmojiCompatConfig(this) { command ->",
      '        Thread(command, "EmojiCompatBundledFont").start()',
      "      }",
      "    // Android 15以降でも未更新のシステムフォントを補う。",
      "    emojiCompatConfig.setUseAfterUpdatableSystemFonts(true)",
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
 * @returns {string} 端末にない絵文字を同梱フォントで補うソース。
 */
function addJavaEmojiCompatInitialization(source) {
  const withImports = mergeContents({
    src: source,
    newSrc: [
      "import androidx.emoji2.bundled.BundledEmojiCompatConfig;",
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
      "    EmojiCompat.Config emojiCompatConfig = new BundledEmojiCompatConfig(",
      '        this, command -> new Thread(command, "EmojiCompatBundledFont").start());',
      "    emojiCompatConfig.setUseAfterUpdatableSystemFonts(true);",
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
  const generate = language === "java" ? addJavaEmojiCompatInitialization : addKotlinEmojiCompatInitialization;
  if (!["java", "kt", "kotlin"].includes(language)) throw new Error(`未対応のMainApplication言語です: ${language}`);
  const result = generate(source.replace(/\r\n/g, "\n"));
  return source.includes("\r\n") ? result.replace(/\n/g, "\r\n") : result;
}

/**
 * Applicationより先に既定のフォントが確定しないよう、EmojiCompatだけ自動初期化から外す。
 * @param {import("@expo/config-plugins").AndroidConfig.Manifest.AndroidManifest} manifest Android Manifest。直接更新する。
 */
function disableEmojiCompatInitializer({ manifest }) {
  const application = manifest.application?.[0];
  if (!application) throw new Error("Android application要素が見つかりません");
  manifest.$["xmlns:tools"] ??= "http://schemas.android.com/tools";
  application.provider ??= [];
  const providers = application.provider;
  const name = "androidx.startup.InitializationProvider";
  let startup = providers.find((provider) => provider.$["android:name"] === name);
  if (!startup) {
    startup = {
      $: { "android:name": name, "android:authorities": `\${applicationId}.androidx-startup`, "tools:node": "merge" },
    };
    providers.push(startup);
  }
  const initializer = "androidx.emoji2.text.EmojiCompatInitializer";
  startup["meta-data"] = [
    ...(startup["meta-data"] ?? []).filter((entry) => entry.$["android:name"] !== initializer),
    { $: { "android:name": initializer, "tools:node": "remove" } },
  ];
}

/**
 * Expo prebuild時に、端末フォントを優先するAndroid EmojiCompatのフォールバック構成を生成する。
 * @param {import("@expo/config-plugins").ExpoConfig} config Expoアプリ設定。
 * @returns {import("@expo/config-plugins").ExpoConfig} Android用modを追加した設定。
 */
function withAndroidEmojiCompat(config) {
  const withManifest = withAndroidManifest(config, (modConfig) => {
    disableEmojiCompatInitializer(modConfig.modResults);
    return modConfig;
  });
  const withDependency = withAppBuildGradle(withManifest, (modConfig) => {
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
module.exports.disableEmojiCompatInitializer = disableEmojiCompatInitializer;
