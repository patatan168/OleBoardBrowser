/** Expo Imageの生成ソースにAndroidのサムネイル描画と取得量表示を組み込む。 */
const { readFile, writeFile, mkdir } = require("node:fs/promises");
const path = require("node:path");

/** SDK更新で置換箇所が変わった場合は、部分適用したソースを使わず停止する。 */
function replaceSdkSource(source, before, after) {
  if (source.split(before).length !== 2) throw new Error(`Expo Imageの置換箇所を特定できません: ${before}`);
  return source.replace(before, after);
}

const replacements = {
  // 画像専用の派生クライアントで接続と各読み取りだけを制限し、転送全体の期限は継承する。
  "okhttp/ExpoImageOkHttpClientGlideModule.kt": [
    [
      "    val client = OkHttpClientProvider.createClient()",
      "    val client = expo.modules.legacytextdecoder.MediaResponseGuard.configure(OkHttpClientProvider.createClient().newBuilder()).build()",
    ],
  ],
  "ExpoImageModule.kt": [
    ['    Name("ExpoImage")', '    Name("ExpoImage")\n    Constant("supportsAdaptiveThumbnailFit") { true }'],
  ],
  "enums/ContentFit.kt": [
    [
      "import android.graphics.RectF",
      "import android.graphics.RectF\nimport expo.modules.image.calculateAdaptiveThumbnailScale",
    ],
    ['  ScaleDown("scale-down");', '  ScaleDown("scale-down"),\n  AdaptiveThumbnail("ole-adaptive-thumbnail");'],
    [
      "      Contain -> setRectToRect(imageRect, viewRect, Matrix.ScaleToFit.START)",
      `      Contain -> setRectToRect(imageRect, viewRect, Matrix.ScaleToFit.START)
      AdaptiveThumbnail -> {
        val scale = calculateAdaptiveThumbnailScale(
          imageRect.width(), imageRect.height(), viewRect.width(), viewRect.height(),
          sourceWidth.toFloat(), sourceHeight.toFloat()
        )
        setScale(scale, scale)
      }`,
    ],
  ],
  "CustomDownsampleStrategy.kt": [
    [
      "    return other is CustomDownsampleStrategy",
      "    return other is CustomDownsampleStrategy && adaptiveThumbnail == other.adaptiveThumbnail",
    ],
    [
      "  override fun hashCode(): Int {\n    return 302008237",
      "  protected open val adaptiveThumbnail = false\n\n  override fun hashCode(): Int {\n    return if (adaptiveThumbnail) 302008238 else 302008237",
    ],
    [
      "  private val decodeFormat: DecodeFormat\n) : CustomDownsampleStrategy() {\n  private var wasTriggered = false",
      "  private val decodeFormat: DecodeFormat\n) : CustomDownsampleStrategy() {\n  override val adaptiveThumbnail = contentFit == ContentFit.AdaptiveThumbnail\n  private var wasTriggered = false",
    ],
    [
      "    ContentFit.Contain -> min(",
      `    ContentFit.AdaptiveThumbnail -> calculateAdaptiveThumbnailScale(
      sourceWidth, sourceHeight, requestedWidth, requestedHeight
    )
    ContentFit.Contain -> min(`,
    ],
  ],
  "ExpoImageViewWrapper.kt": [
    ["    mainHandler.postAtFrontOfQueue {", `    displayThumbnailOrPost(target, resource, isPlaceholder) {`],
    [
      "  private fun configureView(",
      `  // A synchronous memory hit can arrive during onSizeChanged, before child layout.
  // Bind after layout and outside Glide's callback, in time for this frame.
  private fun displayThumbnailOrPost(
    target: ImageViewWrapperTarget,
    resource: Drawable,
    isPlaceholder: Boolean,
    display: Runnable
  ): Boolean {
    if (contentFit == ContentFit.AdaptiveThumbnail &&
      !isPlaceholder && target.hasSource && target.cacheType == ImageCacheType.MEMORY &&
      resource is android.graphics.drawable.BitmapDrawable &&
      (transition?.duration ?: 0) == 0 &&
      firstView.currentTarget == null && secondView.currentTarget == null &&
      firstView.drawable == null && secondView.drawable == null &&
      mainHandler.looper.isCurrentThread
    ) {
      val request = target.request
      androidx.core.view.OneShotPreDrawListener.add(this) {
        if (request != null && request === target.request && request.isComplete) display.run()
      }
      return true
    }
    return mainHandler.postAtFrontOfQueue(display)
  }

  private fun configureView(`,
    ],
    [
      "        diskCacheStrategy(DiskCacheStrategy.NONE)\n      }\n      .customize(blurRadius)",
      `        diskCacheStrategy(DiskCacheStrategy.NONE)
      }
      .customize(\`when\` = contentFit == ContentFit.AdaptiveThumbnail &&
        (cachePolicy == CachePolicy.DISK || cachePolicy == CachePolicy.MEMORY_AND_DISK)) {
        // Keep source bytes shared and prevent reusing an ordinary contain resource.
        diskCacheStrategy(DiskCacheStrategy.DATA)
      }
      .customize(blurRadius)`,
    ],
  ],
  "events/OkHttpProgressListener.kt": [
    [
      "import com.facebook.react.modules.network.ProgressListener",
      "import android.os.SystemClock\nimport com.facebook.react.modules.network.ProgressListener",
    ],
    [
      "  override fun onProgress(bytesWritten: Long, contentLength: Long, done: Boolean) {",
      `  @Volatile private var lastUnknownSizeUpdate = -250L

  override fun onProgress(bytesWritten: Long, contentLength: Long, done: Boolean) {`,
    ],
    [
      "    if (contentLength <= 0 || done) {\n      return\n    }",
      `    if (done || bytesWritten <= 0) return

    // The body still reports actual bytes for a response without Content-Length.
    if (contentLength <= 0) {
      val now = SystemClock.elapsedRealtime()
      if (now - lastUnknownSizeUpdate < 250L) return
      lastUnknownSizeUpdate = now
    }`,
    ],
  ],
};

/** 読み取り専用のSDK入力から置換用Kotlinを作り、倍率関数を同じ生成先へ配置する。 */
async function prepareAndroidImageRenderingSources(sdkDirectory, outputDirectory) {
  await Promise.all(
    Object.entries(replacements).map(async ([name, edits]) => {
      const original = await readFile(path.join(sdkDirectory, name), "utf8");
      const source = edits.reduce((current, [before, after]) => replaceSdkSource(current, before, after), original);
      const output = path.join(outputDirectory, name);
      await mkdir(path.dirname(output), { recursive: true });
      await writeFile(output, source, "utf8");
    }),
  );
  const geometry = await readFile(path.join(__dirname, "AndroidAdaptiveThumbnail.kt"), "utf8");
  await writeFile(path.join(outputDirectory, "AndroidAdaptiveThumbnail.kt"), geometry, "utf8");
}

module.exports = { prepareAndroidImageRenderingSources };
