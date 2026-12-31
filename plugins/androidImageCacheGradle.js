/** SDKソースを生成ディレクトリで組み合わせ、依存パッケージを書き換えずGlideを設定する。 */
const { mergeContents, removeContents } = require("@expo/config-plugins/build/utils/generateCode");

const SOURCE_TAG = "ole-android-image-cache-generated-sources";

/** 旧構成の追加ソース・除外設定を、自分が生成したブロックだけから取り除く。 */
function removeLegacyGlideConfiguration(source) {
  let contents = source;
  for (const tag of ["ole-android-image-cache-glide-module", "ole-android-image-cache-source"]) {
    contents = removeContents({ src: contents, tag }).contents;
  }
  return contents;
}

/** SDKの差し替え対象と生成先だけをモジュールごとに指定する。 */
function mediaSourceProject({ module, task, directory, target, excludes, extra = "" }) {
  return `project(":expo-${module}") { mediaProject ->
  mediaProject.plugins.withId("org.jetbrains.kotlin.android") {
    mediaProject.dependencies.add("implementation", project(":legacy-text-decoder"))
    def preparedSources = mediaProject.tasks.register("prepareOle${task}Sources", Sync) {
      from(mediaProject.file("src/main/java")) {
        exclude(${excludes.map((file) => JSON.stringify(`**/${file}.kt`)).join(", ")})
      }
      from(rootProject.file("${directory}")) {
        into("expo/modules/${target}")
      }
      into(mediaProject.layout.buildDirectory.dir("generated/ole${task}"))
    }
    mediaProject.android.sourceSets.main.java.setSrcDirs([preparedSources])
    mediaProject.kotlin.sourceSets.main.kotlin.setSrcDirs([preparedSources])${extra}
  }
}`;
}

/** KotlinとKSPの設定前に、SDKのソースを生成タスクの出力へ差し替える。 */
function configureAndroidImageCacheGradle(source) {
  const image = mediaSourceProject({
    module: "image",
    task: "ImageCache",
    directory: "ole-image-cache",
    target: "image",
    excludes: [
      "ExpoImageAppGlideModule",
      "ExpoImageModule",
      "CustomDownsampleStrategy",
      "enums/ContentFit",
      "ExpoImageViewWrapper",
      "events/OkHttpProgressListener",
      "okhttp/ExpoImageOkHttpClientGlideModule",
    ],
    extra: `
    mediaProject.plugins.withId("com.google.devtools.ksp") {
      mediaProject.tasks.matching { it.name in ["kspDebugKotlin", "kspReleaseKotlin"] }.configureEach { kspTask ->
        kspTask.doLast {
          def variant = kspTask.name.substring(3, kspTask.name.length() - "Kotlin".length()).uncapitalize()
          def registry = mediaProject.layout.buildDirectory.file("generated/ksp/" + variant + "/kotlin/com/bumptech/glide/GeneratedAppGlideModuleImpl.kt").get().asFile
          if (!registry.exists() || !registry.text.contains("ExpoImageOkHttpClientGlideModule().registerComponents")) {
            throw new GradleException("画像ローダーの登録が欠落しています。:expo-image:clean 後に再ビルドしてください。")
          }
        }
      }
    }`,
  });
  const video = mediaSourceProject({
    module: "video",
    task: "Video",
    directory: "ole-video",
    target: "video/utils",
    excludes: ["utils/DataSourceUtils", "VideoView", "VideoModule"],
  });
  return mergeContents({
    src: removeLegacyGlideConfiguration(source),
    newSrc: `${image}\n\n${video}`,
    tag: SOURCE_TAG,
    anchor: /^allprojects\s*\{/,
    offset: 0,
    comment: "//",
  }).contents;
}

module.exports = { removeLegacyGlideConfiguration, configureAndroidImageCacheGradle };
