/** SDKの不変性、生成の再現性、未知のSDKや未生成ポリシーを扱う境界を確認する。 */
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const require = createRequire(import.meta.url);
const { prepareAndroidImageCacheSources, verifyNativeMediaCachePolicy } = require("./androidImageCacheSources");
const { prepareAndroidImageRenderingSources } = require("./androidImageRenderingSources");
const { createNativeMediaCachePolicy } = require("./mediaCachePolicy");

test("SDKを変更せず再現可能な生成ソースを作り、Glideの標準処理を保持する", async () => {
  const root = await mkdtemp(join(tmpdir(), "ole-glide-sources-"));
  try {
    const sdk = join(root, "sdk.kt");
    const original = await readFile(
      new URL(
        "../node_modules/expo-image/android/src/main/java/expo/modules/image/ExpoImageAppGlideModule.kt",
        import.meta.url,
      ),
      "utf8",
    );
    await writeFile(sdk, original);
    const target = join(root, "generated");
    await prepareAndroidImageCacheSources(sdk, target);
    const generated = await readFile(join(target, "ExpoImageAppGlideModule.kt"), "utf8");
    assert.equal(await readFile(sdk, "utf8"), original);
    await prepareAndroidImageCacheSources(sdk, target);
    assert.equal(await readFile(join(target, "ExpoImageAppGlideModule.kt"), "utf8"), generated);
    assert.match(generated, /ExpoImageDiskCache.Factory/);
    assert.match(generated, /builder.setLogLevel/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("追跡された規則が共有ポリシーと異なる場合は、ビルド前に検出する", async () => {
  const root = await mkdtemp(join(tmpdir(), "ole-native-policy-"));
  try {
    const file = join(root, "Policy.kt");
    await writeFile(file, createNativeMediaCachePolicy());
    await verifyNativeMediaCachePolicy(file);
    await writeFile(file, "old policy");
    await assert.rejects(verifyNativeMediaCachePolicy(file), /cache-policy:generate/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("AndroidのサムネイルはSDKの原本を保ち、デコードと描画で同じ倍率関数を使う", async () => {
  const target = await mkdtemp(join(tmpdir(), "ole-adaptive-thumbnail-"));
  try {
    const sdk = new URL("../node_modules/expo-image/android/src/main/java/expo/modules/image/", import.meta.url);
    const original = await readFile(new URL("enums/ContentFit.kt", sdk), "utf8");
    await prepareAndroidImageRenderingSources(decodeURIComponent(sdk.pathname), target);
    assert.equal(await readFile(new URL("enums/ContentFit.kt", sdk), "utf8"), original);
    assert.match(
      await readFile(join(target, "enums/ContentFit.kt"), "utf8"),
      /AdaptiveThumbnail -> \{\s+val scale = calculateAdaptiveThumbnailScale/,
    );
    assert.match(
      await readFile(join(target, "CustomDownsampleStrategy.kt"), "utf8"),
      /AdaptiveThumbnail -> calculateAdaptiveThumbnailScale/,
    );
    assert.match(
      await readFile(join(target, "ExpoImageModule.kt"), "utf8"),
      /Constant\("supportsAdaptiveThumbnailFit"\) \{ true \}/,
    );
    const wrapper = await readFile(join(target, "ExpoImageViewWrapper.kt"), "utf8");
    assert.match(wrapper, /diskCacheStrategy\(DiskCacheStrategy\.DATA\)/);
    // Glideのコールバック内で既存のリクエストを解除しない。初回の静止画以外はSDKの待ち行列へ戻す。
    assert.match(wrapper, /displayThumbnailOrPost\(target, resource, isPlaceholder\) \{/);
    const dispatch = wrapper.slice(
      wrapper.indexOf("private fun displayThumbnailOrPost"),
      wrapper.indexOf("private fun configureView"),
    );
    assert.match(dispatch, /contentFit == ContentFit.AdaptiveThumbnail/);
    assert.match(dispatch, /!isPlaceholder && target.hasSource && target.cacheType == ImageCacheType.MEMORY/);
    assert.match(dispatch, /resource is android.graphics.drawable.BitmapDrawable/);
    assert.match(dispatch, /firstView.currentTarget == null && secondView.currentTarget == null/);
    assert.match(dispatch, /firstView.drawable == null && secondView.drawable == null/);
    assert.match(dispatch, /OneShotPreDrawListener.add\(this\)/);
    assert.match(dispatch, /request != null && request === target.request && request.isComplete/);
    assert.match(
      dispatch,
      /mainHandler.looper.isCurrentThread[\s\S]+display.run\(\)[\s\S]+mainHandler.postAtFrontOfQueue\(display\)/,
    );
    const progress = await readFile(join(target, "events/OkHttpProgressListener.kt"), "utf8");
    assert.match(progress, /if \(contentLength <= 0\) \{\s+val now = SystemClock.elapsedRealtime\(\)/);
    assert.match(progress, /if \(now - lastUnknownSizeUpdate < 250L\) return/);
    assert.match(progress, /loaded = bytesWritten.toInt\(\),\s+total = contentLength.toInt\(\)/);
  } finally {
    await rm(target, { recursive: true, force: true });
  }
});

test("Glideの通常取得と進捗付き取得で接続と読み取りだけを5秒に制限する", async () => {
  const target = await mkdtemp(join(tmpdir(), "ole-image-timeout-"));
  try {
    const sdk = new URL("../node_modules/expo-image/android/src/main/java/expo/modules/image/", import.meta.url);
    await prepareAndroidImageRenderingSources(decodeURIComponent(sdk.pathname), target);
    const loader = await readFile(join(target, "okhttp/ExpoImageOkHttpClientGlideModule.kt"), "utf8");
    assert.match(loader, /OkHttpClientProvider\.createClient\(\)\.newBuilder\(\)/);
    assert.match(loader, /MediaResponseGuard\.configure\(OkHttpClientProvider\.createClient\(\)\.newBuilder\(\)\)/);
    assert.doesNotMatch(loader, /callTimeout/);
    assert.match(loader, /OkHttpUrlLoader.Factory\(client\)/);
    assert.match(loader, /GlideUrlWrapperLoader.Factory\(client\)/);
  } finally {
    await rm(target, { recursive: true, force: true });
  }
});
