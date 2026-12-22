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

/** KotlinとKSPの設定前に、SDKのソースを生成タスクの出力へ差し替える。 */
function configureAndroidImageCacheGradle(source) {
  const body = `project(":expo-image") { imageProject ->
  imageProject.plugins.withId("org.jetbrains.kotlin.android") {
    def preparedSources = imageProject.tasks.register("prepareOleImageCacheSources", Sync) {
      from(imageProject.file("src/main/java")) {
        exclude("**/ExpoImageAppGlideModule.kt")
        exclude("**/ExpoImageModule.kt", "**/CustomDownsampleStrategy.kt", "**/enums/ContentFit.kt", "**/ExpoImageViewWrapper.kt")
        exclude("**/events/OkHttpProgressListener.kt", "**/okhttp/ExpoImageOkHttpClientGlideModule.kt")
      }
      from(rootProject.file("ole-image-cache")) {
        into("expo/modules/image")
      }
      into(imageProject.layout.buildDirectory.dir("generated/oleImageCache"))
    }
    imageProject.android.sourceSets.main.java.setSrcDirs([preparedSources])
    imageProject.kotlin.sourceSets.main.kotlin.setSrcDirs([preparedSources])
    imageProject.plugins.withId("com.google.devtools.ksp") {
      imageProject.tasks.matching { it.name in ["kspDebugKotlin", "kspReleaseKotlin"] }.configureEach { kspTask ->
        kspTask.doLast {
          def variant = kspTask.name.substring(3, kspTask.name.length() - "Kotlin".length()).uncapitalize()
          def registry = imageProject.layout.buildDirectory.file("generated/ksp/" + variant + "/kotlin/com/bumptech/glide/GeneratedAppGlideModuleImpl.kt").get().asFile
          if (!registry.exists() || !registry.text.contains("ExpoImageOkHttpClientGlideModule().registerComponents")) {
            throw new GradleException("画像ローダーの登録が欠落しています。:expo-image:clean 後に再ビルドしてください。")
          }
        }
      }
    }
  }
}`;
  return mergeContents({
    src: removeLegacyGlideConfiguration(source),
    newSrc: body,
    tag: SOURCE_TAG,
    anchor: /^allprojects\s*\{/,
    offset: 0,
    comment: "//",
  }).contents;
}

module.exports = { removeLegacyGlideConfiguration, configureAndroidImageCacheGradle };
