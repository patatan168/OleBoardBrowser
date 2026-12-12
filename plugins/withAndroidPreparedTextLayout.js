/**
 * Androidで計測時の文字組版を表示にも再利用し、UIスレッドでの重複組版を減らす。
 * Android 15〜16でEmojiCompatの準備が間に合った場合は、組版に絵文字補完を組み込む。
 * RN 0.86の内部設定を使うため、STABLEの他の設定は委譲し、描画開始前だけ上書きする。
 */
const { readFile, writeFile } = require("node:fs/promises");
const path = require("node:path");
const { withMainApplication, withProjectBuildGradle } = require("@expo/config-plugins");
const { mergeContents } = require("@expo/config-plugins/build/utils/generateCode");

const initialization = `    // loadReactNativeが登録したSTABLEの設定を維持し、ReactHostの初期化前だけ変更する。
    if (DefaultNewArchitectureEntryPoint.releaseLevel == ReleaseLevel.STABLE &&
        android.os.Build.VERSION.SDK_INT >= 35) {
      val preparedTextDefaults = ReactNativeFeatureFlagsOverrides_RNOSS_Stable_Android()
      val accessedBeforePreparedText = ReactNativeFeatureFlags.dangerouslyForceOverride(
        object : ReactNativeFeatureFlagsProvider by preparedTextDefaults {
          override fun enablePreparedTextLayout() = android.os.Build.VERSION.SDK_INT >= 37 ||
            EmojiPreparedTextPackage.isReady()
          override fun enableViewRecycling() = enablePreparedTextLayout()
          // 組版済みのTextViewは共通フラグだけを参照する。従来のTextViewは個別フラグで除く。
          override fun enableViewRecyclingForText() = false
          override fun enableViewRecyclingForView() = false
          override fun enableViewRecyclingForImage() = false
          override fun enableViewRecyclingForScrollView() = false
        }
      )
      check(accessedBeforePreparedText?.contains("enablePreparedTextLayout") != true &&
        accessedBeforePreparedText?.contains("enableViewRecycling") != true) {
        "Prepared text layout and recycling must be configured before ReactHost initializes the renderer"
      }
    }`;

/**
 * Kotlinの起動処理へ、標準のネイティブ読込直後・ReactHost生成前の設定を追加する。
 * @param {string} source MainApplicationのソース。
 * @param {string} language 生成言語。現在のプロジェクトが使うKotlinだけを受け付ける。
 * @returns {string} 同じ設定を重複挿入しない起動ソース。
 * @throws 起動順序・言語を特定できない場合、誤った位置へ設定せずビルドを止める。
 */
function addPreparedTextLayoutPolicy(source, language) {
  if (language !== "kt" && language !== "kotlin") throw new Error(`未対応のMainApplication言語です: ${language}`);
  const loadReactNative = /^[ \t]*loadReactNative\(this\)[ \t]*\r?$/gm;
  const packageList = /^[ \t]*PackageList\(this\)\.packages\.apply \{[ \t]*\r?$/gm;
  if ((source.match(loadReactNative) ?? []).length !== 1)
    throw new Error("文字組版再利用の設定位置となるloadReactNative(this)を一意に特定できません。");
  if ((source.match(packageList) ?? []).length !== 1)
    throw new Error("文字組版用のReactパッケージを設定する位置を一意に特定できません。");
  const newline = source.includes("\r\n") ? "\r\n" : "\n";
  const imports = mergeContents({
    src: source.replace(/\r\n/g, "\n"),
    newSrc: [
      "ReactNativeFeatureFlags",
      "ReactNativeFeatureFlagsProvider",
      "ReactNativeFeatureFlagsOverrides_RNOSS_Stable_Android",
    ]
      .map((name) => `import com.facebook.react.internal.featureflags.${name}`)
      .join("\n"),
    tag: "ole-prepared-text-layout-imports",
    anchor: /^package\s+.+$/,
    offset: 1,
    comment: "//",
  }).contents;
  const packages = mergeContents({
    src: imports,
    newSrc: "          EmojiPreparedTextPackage.install(this)",
    tag: "ole-prepared-text-emoji-package",
    anchor: packageList,
    offset: 1,
    comment: "//",
  }).contents;
  const emojiLoad = mergeContents({
    src: packages,
    newSrc: "    EmojiPreparedTextPackage.startEmojiLoad()",
    tag: "ole-prepared-text-emoji-load",
    anchor: loadReactNative,
    offset: 0,
    comment: "//",
  }).contents;
  const result = mergeContents({
    src: emojiLoad,
    newSrc: initialization,
    tag: "ole-prepared-text-layout-install",
    anchor: loadReactNative,
    offset: 1,
    comment: "//",
  }).contents;
  return result.replace(/\n/g, newline);
}

/**
 * ExpoのAndroidビルドへ、組版済みTextViewの再利用前に古い読み上げ状態を消す処理を加える。
 * @param {string} source AndroidプロジェクトのGradleソース。
 * @param {string} fragment Androidビルドへ追加するASM変換。
 * @returns {string} 同じ変換を重複登録しないGradleソース。
 */
function addPreparedTextRecyclerReset(source, fragment) {
  const newline = source.includes("\r\n") ? "\r\n" : "\n";
  const sectionStart = fragment.indexOf("/**");
  if (sectionStart < 0) throw new Error("文字Viewを初期化するGradle変換を読み込めません。");
  const imports = mergeContents({
    src: source.replace(/\r\n/g, "\n"),
    newSrc: fragment.slice(0, sectionStart).trim(),
    tag: "ole-prepared-text-recycling-imports",
    anchor: /^buildscript\s*\{/,
    offset: 0,
    comment: "//",
  }).contents;
  const result = mergeContents({
    src: imports,
    newSrc: fragment.slice(sectionStart).trim(),
    tag: "ole-prepared-text-recycling-reset",
    anchor: /^allprojects\s*\{/,
    offset: 0,
    comment: "//",
  }).contents;
  return result.replace(/\n/g, newline);
}

/** 生成対象のAndroidアプリへ文字組版再利用の制御を組み込む。 */
function withAndroidPreparedTextLayout(config) {
  const withLayout = withMainApplication(config, async (modConfig) => {
    const application = modConfig.modResults;
    const contents = addPreparedTextLayoutPolicy(application.contents, application.language);
    const packageName = /^package\s+([\w.]+)/m.exec(contents)?.[1];
    if (!packageName) throw new Error("文字組版用Javaソースを配置するパッケージを特定できません。");
    if (!modConfig.modRequest.introspect) {
      const fileName = "EmojiPreparedTextPackage.java";
      const source = await readFile(path.join(__dirname, fileName), "utf8");
      await writeFile(
        path.join(path.dirname(application.path), fileName),
        source.replace(/^package\s+[\w.]+;/m, `package ${packageName};`),
        "utf8",
      );
    }
    application.contents = contents;
    return modConfig;
  });
  return withProjectBuildGradle(withLayout, async (modConfig) => {
    const buildGradle = modConfig.modResults;
    if (buildGradle.language !== "groovy") {
      throw new Error(`未対応のAndroid Gradle言語です: ${buildGradle.language}`);
    }
    const fragment = await readFile(path.join(__dirname, "androidPreparedTextRecycler.gradle"), "utf8");
    buildGradle.contents = addPreparedTextRecyclerReset(buildGradle.contents, fragment);
    return modConfig;
  });
}

module.exports = withAndroidPreparedTextLayout;
module.exports.addPreparedTextRecyclerReset = addPreparedTextRecyclerReset;
module.exports.addPreparedTextLayoutPolicy = addPreparedTextLayoutPolicy;
