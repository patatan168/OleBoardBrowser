/** インストール済みSDKと生成処理の組み合わせを検証する。 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import test from "node:test";
import { isManualRetryStatus } from "../src/functions/media/mediaHttpFailure.ts";

const require = createRequire(import.meta.url);
const { configureVideoSource } = require("./androidVideoHttpPolicy");
const { configureAndroidImageCacheGradle } = require("./androidImageCacheGradle");
const sdk = await readFile(
  new URL(
    "../node_modules/expo-video/android/src/main/java/expo/modules/video/utils/DataSourceUtils.kt",
    import.meta.url,
  ),
  "utf8",
);

test("動画の通常再生とキャッシュ再生に共通の通信設定を適用し、SDKの設定箇所が増減したら停止する", () => {
  const source = configureVideoSource(sdk);
  assert.match(source, /MediaResponseGuard\.configure\(OkHttpClient\.Builder\(\)\)/);
  assert.match(source, /if \(fallbackOnTransportError\) TransportFallbackLoadErrorHandlingPolicy\(\)/);
  assert.match(source, /setLoadErrorHandlingPolicy\(MediaHttpPolicy\(policy\)\)/);
  assert.throws(() => configureVideoSource(""), /特定できません/);
  assert.throws(() => configureVideoSource(sdk + sdk), /特定できません/);
});

test("動画・画像の生成タスクはprebuildを繰り返しても重複しない", () => {
  const once = configureAndroidImageCacheGradle("allprojects {\n}\n");
  assert.equal(configureAndroidImageCacheGradle(once), once);
  for (const name of ["ImageCache", "Video"]) {
    assert.equal(once.split(`prepareOle${name}Sources`).length, 2);
  }
});

test("Android動画とアプリ側で手動再取得を待つHTTPステータスを一致させる", async () => {
  const kotlin = await readFile(new URL("./MediaHttpPolicy.kt", import.meta.url), "utf8");
  const codes = kotlin
    .match(/stopCodes = setOf\(([\d, ]+)\)/)?.[1]
    .split(",")
    .map(Number);
  assert.ok(codes);
  for (let code = 400; code < 600; code++)
    assert.equal(codes.includes(code), isManualRetryStatus(code), `HTTP ${code}`);
});
