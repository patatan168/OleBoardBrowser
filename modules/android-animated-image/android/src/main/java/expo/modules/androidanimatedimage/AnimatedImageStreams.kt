/** アニメーション画像の取得、段階読み込み、サムネイル生成、原本保存を管理する。 */
package expo.modules.androidanimatedimage

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.util.Log
import android.webkit.WebResourceResponse
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.io.SequenceInputStream
import java.util.LinkedHashMap
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import expo.modules.legacytextdecoder.Http3Transport
import okhttp3.Request

internal const val LOG_TAG = "AndroidAnimatedImage"

/** HTTP/3を優先し、指定した配信元ではHTTP/2を避けてキャッシュへストリーミング保存する。 */
internal suspend fun downloadFileHttp1(
  context: Context,
  sourceUri: String,
  destinationUri: String,
  headers: Map<String, String>,
  http1Fallback: Boolean = true,
  preview: PreviewDownload? = null,
): String =
  withContext(Dispatchers.IO) {
    val destination = Uri.parse(destinationUri)
    if (destination.scheme != "file") throw IllegalArgumentException("保存先はfile URIに限ります")
    val destinationPath = destination.path ?: throw IllegalArgumentException("保存先パスがありません")
    val target = File(destinationPath).canonicalFile
    val cacheRoot = context.cacheDir.canonicalFile
    if (!target.path.startsWith(cacheRoot.path + File.separator)) {
      throw IllegalArgumentException("アプリのキャッシュ外へは保存できません")
    }
    target.parentFile?.mkdirs()
    val request = Request.Builder().url(sourceUri).apply {
      headers.forEach { (name, value) -> addHeader(name, value) }
    }.build()
    val startedAt = System.nanoTime()
    val client = if (http1Fallback) http1Client else mediaClient
    val call = client.newCall(request)
    (preview?.open(call) ?: call.execute()).use { response ->
      if (!response.isSuccessful) throw IllegalStateException("メディア取得に失敗しました: HTTP ${response.code}")
      val body = response.body ?: throw IllegalStateException("メディア応答が空です")
      body.byteStream().use { input ->
        FileOutputStream(target).use { output -> input.copyTo(output, 64 * 1024) }
      }
      val durationMs = (System.nanoTime() - startedAt) / 1_000_000
      Log.i(LOG_TAG, "downloaded ${target.length()} bytes via ${response.protocol} in ${durationMs}ms")
    }
    destinationUri
  }

// 両クライアントとも配信元が通知したHTTP/3を利用する。フォールバック先は配信元のHTTP/2対応に合わせる。
private val http1Client = Http3Transport.createMediaClient(http1Fallback = true)
private val mediaClient = Http3Transport.createMediaClient()

private val gifThumbnailRangeSizes = intArrayOf(256 * 1024, 512 * 1024, 1024 * 1024, 2 * 1024 * 1024)
private const val PREFIX_CACHE_ENTRIES = 4
private const val GIF_TRAILER: Byte = 0x3b
private val animationPrefixes = object : LinkedHashMap<String, ByteArray>(PREFIX_CACHE_ENTRIES, 0.75f, true) {
  override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, ByteArray>?): Boolean {
    return size > PREFIX_CACHE_ENTRIES
  }
}

private const val DETECTION_PREFIX_MAXIMUM_BYTES = 2 * 1024 * 1024

/** 実データのフレーム構造を読み、複数フレームの画像形式だけを返す。 */
internal suspend fun detectAnimatedImageFormat(
  context: Context,
  sourceUri: String,
  headers: Map<String, String>,
): String? = withContext(Dispatchers.IO) {
  val uri = Uri.parse(sourceUri)
  if (uri.scheme == "file") {
    val source = validateCacheFile(context, sourceUri)
    if (!source.isFile || source.length() <= 0) return@withContext null
    return@withContext FileInputStream(source).use(::inspectAnimatedImageFormat)
  }
  if (uri.scheme != "http" && uri.scheme != "https") return@withContext null
  val request = Request.Builder().url(sourceUri).apply {
    headers.forEach { (name, value) -> addHeader(name, value) }
    header("Range", "bytes=0-${DETECTION_PREFIX_MAXIMUM_BYTES - 1}")
  }.build()
  http1Client.newCall(request).execute().use { response ->
    if (!response.isSuccessful) throw IllegalStateException("画像形式の判定に失敗しました: HTTP ${response.code}")
    val body = response.body ?: throw IllegalStateException("画像形式の判定応答が空です")
    val recording = PrefixRecordingInputStream(body.byteStream(), DETECTION_PREFIX_MAXIMUM_BYTES)
    val format = inspectAnimatedImageFormat(recording)
    if (format != null && !recording.exceededLimit) {
      rememberAnimationPrefix(sourceUri, recording.prefix())
    }
    format
  }
}

/** GIF先頭フレームだけをRange取得し、一覧用の縮小PNGへ保存する。 */
internal suspend fun createGifThumbnail(
  context: Context,
  sourceUri: String,
  destinationUri: String,
  headers: Map<String, String>,
  maximumPixels: Int,
): String = withContext(Dispatchers.IO) {
  require(maximumPixels in 64..2048) { "サムネイル寸法が範囲外です" }
  val target = validateCacheFile(context, destinationUri)
  target.parentFile?.mkdirs()
  val startedAt = System.nanoTime()
  var frameBytes: ByteArray? = null
  for (rangeSize in gifThumbnailRangeSizes) {
    val request = Request.Builder().url(sourceUri).header("Range", "bytes=0-${rangeSize - 1}").apply {
      headers.forEach { (name, value) -> addHeader(name, value) }
    }.build()
    val partialBytes = http1Client.newCall(request).execute().use { response ->
      if (response.code != 200 && response.code != 206) {
        throw IllegalStateException("GIFサムネイル取得に失敗しました: HTTP ${response.code}")
      }
      val body = response.body ?: throw IllegalStateException("GIFサムネイル応答が空です")
      readAtMost(body.byteStream(), rangeSize)
    }
    rememberAnimationPrefix(sourceUri, partialBytes)
    val frameEnd = findFirstGifFrameEnd(partialBytes) ?: continue
    frameBytes = partialBytes.copyOf(frameEnd + 1).also { it[frameEnd] = GIF_TRAILER }
    break
  }
  val sourceBytes = frameBytes ?: throw IllegalStateException("先頭2MBからGIFの最初のフレームを取得できません")
  val sourceBitmap = BitmapFactory.decodeByteArray(sourceBytes, 0, sourceBytes.size)
    ?: throw IllegalStateException("GIFの最初のフレームをデコードできません")
  val longestSide = maxOf(sourceBitmap.width, sourceBitmap.height)
  val outputBitmap = if (longestSide > maximumPixels) {
    val scale = maximumPixels.toFloat() / longestSide
    Bitmap.createScaledBitmap(
      sourceBitmap,
      maxOf(1, (sourceBitmap.width * scale).toInt()),
      maxOf(1, (sourceBitmap.height * scale).toInt()),
      true,
    )
  } else {
    sourceBitmap
  }
  try {
    FileOutputStream(target).use { output ->
      if (!outputBitmap.compress(Bitmap.CompressFormat.PNG, 100, output)) {
        throw IllegalStateException("GIFサムネイルをPNGへ変換できません")
      }
    }
  } finally {
    if (outputBitmap !== sourceBitmap) outputBitmap.recycle()
    sourceBitmap.recycle()
  }
  val durationMs = (System.nanoTime() - startedAt) / 1_000_000
  Log.i(LOG_TAG, "thumbnailled ${sourceBytes.size - 1} GIF bytes in ${durationMs}ms")
  destinationUri
}

/** 応答を指定上限まで読み、Range非対応サーバーでも全ファイルを保持しない。 */
private fun readAtMost(input: java.io.InputStream, maximumBytes: Int): ByteArray {
  val output = ByteArrayOutputStream(minOf(maximumBytes, 256 * 1024))
  val buffer = ByteArray(32 * 1024)
  var remaining = maximumBytes
  while (remaining > 0) {
    val read = input.read(buffer, 0, minOf(buffer.size, remaining))
    if (read < 0) break
    output.write(buffer, 0, read)
    remaining -= read
  }
  return output.toByteArray()
}

/** 形式判定とサムネイル取得のうち、再利用できる最長の先頭バイト列を保持する。 */
private fun rememberAnimationPrefix(uri: String, bytes: ByteArray) {
  synchronized(animationPrefixes) {
    if (bytes.size > (animationPrefixes[uri]?.size ?: 0)) animationPrefixes[uri] = bytes
  }
}

/** 全形式で先読みと低速時のディスク退避を共有し、後続の取得をWebViewと並行する。 */
internal fun openAnimatedImageStream(
  context: Context,
  sourceUri: String,
  userAgent: String?,
  cacheUri: String?,
  mediaType: String,
  mimeType: String,
): WebResourceResponse {
  val cachedPrefix = synchronized(animationPrefixes) { animationPrefixes[sourceUri] }
  val request = Request.Builder().url(sourceUri).apply {
    if (!userAgent.isNullOrBlank()) header("User-Agent", userAgent)
    if (cachedPrefix != null) header("Range", "bytes=${cachedPrefix.size}-")
  }.build()
  val first = http1Client.newCall(request).execute()
  // 短い画像の全体を取得済みの場合や、配信元が別の範囲を返した場合は先頭から取り直す。
  val retry = cachedPrefix != null && (first.code == 416 ||
    (first.code == 206 && first.header("Content-Range")?.startsWith("bytes ${cachedPrefix.size}-", true) != true))
  val response = if (retry) {
    first.close()
    http1Client.newCall(request.newBuilder().removeHeader("Range").build()).execute()
  } else first
  if (!response.isSuccessful) {
    response.close()
    throw IllegalStateException("アニメーション画像ストリーム取得に失敗しました: HTTP ${response.code}")
  }
  try {
    val body = response.body ?: throw IllegalStateException("アニメーション画像ストリーム応答が空です")
    val reusedPrefix = cachedPrefix?.takeIf { !retry && response.code == 206 } ?: ByteArray(0)
    val networkContentLength = body.contentLength()
    val expectedCacheBytes = networkContentLength.takeIf { it >= 0 }?.plus(reusedPrefix.size.toLong())
    val networkStream = body.byteStream()
    val buffered = AnimatedPlaybackBuffer(mediaType).apply {
      if (reusedPrefix.isNotEmpty()) write(reusedPrefix, 0, reusedPrefix.size)
    }
    val chunk = ByteArray(64 * 1024)
    val sampleStartedAt = System.nanoTime()
    var networkBytesRead = 0
    var reachedEnd = false
    while (buffered.size() < STREAM_BUFFER_MAXIMUM_BYTES) {
      if (buffered.ready()) break
      val read = networkStream.read(chunk, 0, minOf(chunk.size, STREAM_BUFFER_MAXIMUM_BYTES - buffered.size()))
      if (read < 0) {
        reachedEnd = true
        break
      }
      buffered.write(chunk, 0, read)
      networkBytesRead += read
    }
    val bufferedBytes = buffered.toByteArray()
    if (!hasExpectedAnimatedImageHeader(bufferedBytes, mediaType)) {
      throw IllegalStateException("${mediaType.uppercase()}ではない応答を受信しました")
    }
    val state = buffered.frames
    val sampleElapsedMs = (System.nanoTime() - sampleStartedAt) / 1_000_000
    Log.i(
      LOG_TAG,
      "prebuffered ${bufferedBytes.size} $mediaType bytes (${state.frameCount} frames, ${state.durationMs}ms) in ${sampleElapsedMs}ms",
    )
    val cacheTarget = cacheUri?.let { uri ->
      runCatching { validateCacheFile(context, uri) }
        .onFailure { Log.w(LOG_TAG, "animation cache target rejected", it) }
        .getOrNull()
    }
    val downloadComplete = reachedEnd ||
      (expectedCacheBytes != null && bufferedBytes.size.toLong() >= expectedCacheBytes)
    if (cacheTarget != null && buffered.shouldPrebuffer(networkBytesRead, sampleElapsedMs, downloadComplete)) {
      val tailBytes = buffered.estimatedTailBytes()
      Log.i(LOG_TAG, "slow $mediaType stream detected; buffering until the last $tailBytes bytes")
      val preparedStream = prepareSlowAnimationStream(
        target = cacheTarget,
        bufferedBytes = bufferedBytes,
        remainingStream = networkStream,
        expectedBytes = expectedCacheBytes,
        tailBytes = tailBytes,
      )
      return WebResourceResponse(mimeType, null, preparedStream)
    }
    val fullStream = SequenceInputStream(ByteArrayInputStream(bufferedBytes), networkStream)
    val outputStream = cacheTarget?.let { target ->
      createAnimatedImageCacheInputStream(fullStream, target, expectedCacheBytes)
    } ?: fullStream
    return WebResourceResponse(mimeType, null, outputStream)
  } catch (error: Throwable) {
    response.close()
    throw error
  }
}

/** 低速時は末尾数フレーム相当を残してディスクへ先読みし、残りだけ再生と並行取得する。 */
private fun prepareSlowAnimationStream(
  target: File,
  bufferedBytes: ByteArray,
  remainingStream: InputStream,
  expectedBytes: Long?,
  tailBytes: Long,
): InputStream {
  val temporary = File(target.parentFile, "${target.name}.${System.nanoTime()}.part")
  var totalBytes = bufferedBytes.size.toLong()
  try {
    var reachedEnd = false
    val waitUntilBytes = expectedBytes
      ?.minus(tailBytes)
      ?.coerceAtLeast(totalBytes)
      ?: Long.MAX_VALUE
    FileOutputStream(temporary).use { output ->
      output.write(bufferedBytes)
      val chunk = ByteArray(64 * 1024)
      while (totalBytes < waitUntilBytes) {
        val requestBytes = minOf(chunk.size.toLong(), waitUntilBytes - totalBytes).toInt()
        val read = remainingStream.read(chunk, 0, requestBytes)
        if (read < 0) {
          reachedEnd = true
          break
        }
        output.write(chunk, 0, read)
        totalBytes += read
      }
      output.flush()
    }
    if (reachedEnd || (expectedBytes != null && totalBytes >= expectedBytes)) {
      remainingStream.close()
      val completedFile = finalizeAnimatedImageCacheFile(temporary, target, expectedBytes, totalBytes)
      Log.i(LOG_TAG, "cached $totalBytes animation bytes")
      return FileInputStream(completedFile)
    }
    Log.i(LOG_TAG, "starting playback with ${expectedBytes?.minus(totalBytes) ?: -1} animation bytes remaining")
    val prefix = FileInputStream(temporary)
    val tail = try {
      AnimatedImageCacheInputStream(remainingStream, target, expectedBytes, ::reportAnimatedImageCacheFailure, temporary, totalBytes)
    } catch (error: Throwable) {
      runCatching { prefix.close() }
      throw error
    }
    return SequenceInputStream(prefix, tail)
  } catch (error: Throwable) {
    temporary.delete()
    throw error
  }
}

/** キャッシュ準備に失敗しても再生を止めず、元のストリームへ戻す。 */
private fun createAnimatedImageCacheInputStream(input: InputStream, target: File, expectedBytes: Long?): InputStream {
  return runCatching { AnimatedImageCacheInputStream(input, target, expectedBytes, ::reportAnimatedImageCacheFailure) }
    .onFailure(::reportAnimatedImageCacheFailure)
    .getOrDefault(input)
}

/** 原本キャッシュの準備・書き込み・確定に失敗した理由をログへ残す。 */
private fun reportAnimatedImageCacheFailure(error: Throwable) {
  Log.w(LOG_TAG, "animated image cache failed", error)
}

/** file URIがアプリのキャッシュ内を指すことを検証する。 */
internal fun validateCacheFile(context: Context, fileUri: String): File {
  val uri = Uri.parse(fileUri)
  if (uri.scheme != "file") throw IllegalArgumentException("保存先はfile URIに限ります")
  val path = uri.path ?: throw IllegalArgumentException("保存先パスがありません")
  val target = File(path).canonicalFile
  val cacheRoot = context.cacheDir.canonicalFile
  if (!target.path.startsWith(cacheRoot.path + File.separator)) {
    throw IllegalArgumentException("アプリのキャッシュ外へは保存できません")
  }
  return target
}
