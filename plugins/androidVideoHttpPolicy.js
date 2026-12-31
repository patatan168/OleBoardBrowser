/** expo-videoの再生・キャッシュ再生で同じHTTP失敗判定を使う。 */
const { copyFile, readFile, writeFile, mkdir } = require("node:fs/promises");
const path = require("node:path");
const { prepareVideoControls } = require("./androidVideoControls");

/** SDK側の通信障害時のトラック切り替えは維持し、メディア共通の通信設定を適用する。 */
async function prepareAndroidVideoHttpPolicy(projectRoot, androidRoot) {
  const sdk = path.dirname(require.resolve("expo-video/package.json", { paths: [projectRoot] }));
  const source = await readFile(
    path.join(sdk, "android/src/main/java/expo/modules/video/utils/DataSourceUtils.kt"),
    "utf8",
  );
  const configured = configureVideoSource(source);
  const output = path.join(androidRoot, "ole-video");
  await mkdir(output, { recursive: true });
  await Promise.all([
    prepareVideoControls(sdk, output),
    writeFile(path.join(output, "DataSourceUtils.kt"), configured),
    copyFile(path.join(__dirname, "MediaHttpPolicy.kt"), path.join(output, "MediaHttpPolicy.kt")),
  ]);
}

/** SDKの変更で置換位置が曖昧になったら、部分適用した状態でのビルドを防ぐ。 */
function configureVideoSource(source) {
  const factory = `  if (fallbackOnTransportError) {
    factory.setLoadErrorHandlingPolicy(TransportFallbackLoadErrorHandlingPolicy())
  }`;
  const client = "val clientBuilder = OkHttpClient.Builder()";
  if (source.split(factory).length !== 2 || source.split(client).length !== 2) {
    throw new Error("expo-videoの再試行設定を特定できません");
  }
  return source
    .replace(
      client,
      "val clientBuilder = expo.modules.legacytextdecoder.MediaResponseGuard.configure(OkHttpClient.Builder())",
    )
    .replace(
      factory,
      `  val policy = if (fallbackOnTransportError) TransportFallbackLoadErrorHandlingPolicy()
    else androidx.media3.exoplayer.upstream.DefaultLoadErrorHandlingPolicy()
  factory.setLoadErrorHandlingPolicy(MediaHttpPolicy(policy))`,
    );
}

module.exports = { prepareAndroidVideoHttpPolicy, configureVideoSource };
