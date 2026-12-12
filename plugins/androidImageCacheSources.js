/** SDK標準のGlide設定を読み、容量だけを調整した生成ファイルを別の場所へ作る。 */
const { mkdir, readFile, writeFile } = require("node:fs/promises");
const path = require("node:path");
const { policy, createImageCacheCapacityExpression, createNativeMediaCachePolicy } = require("./mediaCachePolicy");

const CAPACITY_BLOCK = /\/\* ole-image-cache-start \*\/[\s\S]*?\/\* ole-image-cache-end \*\//g;

/** SDKの修復ラッパー・ローダー登録を保持し、生成側のGlide設定だけを変更する。 */
function configureAndroidImageCacheGlideModule(source, contract = policy) {
  const original = source.replace(CAPACITY_BLOCK, "InternalCacheDiskCacheFactory(context)");
  const factory = "InternalCacheDiskCacheFactory(context)";
  if (original.split(factory).length !== 2) {
    throw new Error("Expo ImageのGlide容量設定を特定できません。SDKのソースを確認してください。");
  }
  return original.replace(
    factory,
    `/* ole-image-cache-start */
        InternalCacheDiskCacheFactory(
          context,
          ${createImageCacheCapacityExpression(contract)}
        )
        /* ole-image-cache-end */`,
  );
}

/** 追跡されているKotlin規則が古ければ、入力ファイルを変更せずビルドを止める。 */
async function verifyNativeMediaCachePolicy(sourcePath) {
  if ((await readFile(sourcePath, "utf8")) !== createNativeMediaCachePolicy()) {
    throw new Error("キャッシュ規則が未生成です。npm run cache-policy:generate を実行してください。");
  }
}

/** SDKファイルは読み取り専用とし、アプリの生成ディレクトリへ置換用ファイルを出力する。 */
async function prepareAndroidImageCacheSources(sdkModulePath, outputDirectory) {
  const configured = configureAndroidImageCacheGlideModule(await readFile(sdkModulePath, "utf8"));
  await mkdir(outputDirectory, { recursive: true });
  await writeFile(path.join(outputDirectory, "ExpoImageAppGlideModule.kt"), configured, "utf8");
}

module.exports = {
  configureAndroidImageCacheGlideModule,
  verifyNativeMediaCachePolicy,
  prepareAndroidImageCacheSources,
};
