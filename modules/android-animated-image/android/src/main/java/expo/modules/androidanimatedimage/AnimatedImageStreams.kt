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
  image: Boolean = true,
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
    val client = when {
      http1Fallback -> http1Client
      image -> imageClient
      else -> mediaClient
    }
    client.newCall(request).execute().use { response ->
      if (!response.isSuccessful) throw IllegalStateException("画像取得に失敗しました: HTTP ${response.code}")
      val body = response.body ?: throw IllegalStateException("画像応答が空です")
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
private val imageClient = Http3Transport.createMediaClient()
private val mediaClient by lazy { Http3Transport.createMediaClient(image = false) }

private val gifThumbnailRangeSizes = intArrayOf(256 * 1024, 512 * 1024, 1024 * 1024, 2 * 1024 * 1024)
private const val GIF_STREAM_BUFFER_TARGET_MS = 1500
private const val GIF_STREAM_BUFFER_MINIMUM_FRAMES = 6
private const val GIF_STREAM_BUFFER_MAXIMUM_BYTES = 2 * 1024 * 1024
private const val GIF_SLOW_NETWORK_MINIMUM_SAMPLE_MS = 350
private const val GIF_SLOW_NETWORK_MINIMUM_SAMPLE_BYTES = 32 * 1024
private const val GIF_SLOW_NETWORK_SAFETY_RATIO = 1.25
private const val GIF_SLOW_NETWORK_TAIL_FRAMES = 12
private const val GIF_PREFIX_CACHE_ENTRIES = 4
private const val GIF_TRAILER: Byte = 0x3b
private val gifPrefixCache = object : LinkedHashMap<String, ByteArray>(GIF_PREFIX_CACHE_ENTRIES, 0.75f, true) {
  override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, ByteArray>?): Boolean {
    return size > GIF_PREFIX_CACHE_ENTRIES
  }
}

private const val DETECTION_PREFIX_MAXIMUM_BYTES = 2 * 1024 * 1024
private const val ANIMATED_IMAGE_HEADER_MAXIMUM_BYTES = 64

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
    if (format == "gif" && !recording.exceededLimit) {
      synchronized(gifPrefixCache) { gifPrefixCache[sourceUri] = recording.prefix() }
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
    synchronized(gifPrefixCache) {
      val previous = gifPrefixCache[sourceUri]
      if (previous == null || previous.size < partialBytes.size) gifPrefixCache[sourceUri] = partialBytes
    }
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

/** GIFヘッダーから最初の画像データ終端を探し、末尾追加位置を返す。 */
private fun findFirstGifFrameEnd(bytes: ByteArray): Int? {
  if (bytes.size < 13 || (!bytes.startsWithAscii("GIF87a") && !bytes.startsWithAscii("GIF89a"))) return null
  var offset = 13
  val globalTablePacked = bytes[10].toInt() and 0xff
  if (globalTablePacked and 0x80 != 0) offset += 3 * (1 shl ((globalTablePacked and 0x07) + 1))
  while (offset < bytes.size) {
    when (bytes[offset++].toInt() and 0xff) {
      0x21 -> {
        if (offset >= bytes.size) return null
        offset += 1
        offset = skipGifSubBlocks(bytes, offset) ?: return null
      }
      0x2c -> {
        if (offset + 9 > bytes.size) return null
        val localTablePacked = bytes[offset + 8].toInt() and 0xff
        offset += 9
        if (localTablePacked and 0x80 != 0) offset += 3 * (1 shl ((localTablePacked and 0x07) + 1))
        if (offset >= bytes.size) return null
        offset += 1
        return skipGifSubBlocks(bytes, offset)
      }
      0x3b -> return null
      else -> return null
    }
  }
  return null
}

/** GIFの可変長サブブロック列を終端まで読み飛ばす。 */
private fun skipGifSubBlocks(bytes: ByteArray, initialOffset: Int): Int? {
  var offset = initialOffset
  while (offset < bytes.size) {
    val length = bytes[offset++].toInt() and 0xff
    if (length == 0) return offset
    if (offset + length > bytes.size) return null
    offset += length
  }
  return null
}

private data class GifBufferState(val durationMs: Int, val frameCount: Int)

/** 完結したGIFフレーム数と、それらの表示時間を先頭バイト列から数える。 */
private fun inspectGifBuffer(bytes: ByteArray): GifBufferState {
  if (bytes.size < 13 || (!bytes.startsWithAscii("GIF87a") && !bytes.startsWithAscii("GIF89a"))) {
    return GifBufferState(0, 0)
  }
  var offset = 13
  val globalTablePacked = bytes[10].toInt() and 0xff
  if (globalTablePacked and 0x80 != 0) offset += 3 * (1 shl ((globalTablePacked and 0x07) + 1))
  var pendingDelayMs = 100
  var durationMs = 0
  var frameCount = 0
  while (offset < bytes.size) {
    when (bytes[offset++].toInt() and 0xff) {
      0x21 -> {
        if (offset >= bytes.size) break
        val extensionType = bytes[offset++].toInt() and 0xff
        if (extensionType == 0xf9) {
          if (offset + 6 > bytes.size || (bytes[offset].toInt() and 0xff) != 4) break
          val delayHundredths = (bytes[offset + 2].toInt() and 0xff) or
            ((bytes[offset + 3].toInt() and 0xff) shl 8)
          pendingDelayMs = maxOf(20, delayHundredths * 10)
        }
        offset = skipGifSubBlocks(bytes, offset) ?: break
      }
      0x2c -> {
        if (offset + 9 > bytes.size) break
        val localTablePacked = bytes[offset + 8].toInt() and 0xff
        offset += 9
        if (localTablePacked and 0x80 != 0) offset += 3 * (1 shl ((localTablePacked and 0x07) + 1))
        if (offset >= bytes.size) break
        offset += 1
        val frameEnd = skipGifSubBlocks(bytes, offset) ?: break
        offset = frameEnd
        frameCount += 1
        durationMs += pendingDelayMs
        pendingDelayMs = 100
      }
      0x3b -> break
      else -> break
    }
  }
  return GifBufferState(durationMs, frameCount)
}

/** WebViewへ渡す前にGIFの冒頭を時間基準で貯め、初回再生の通信待ちを減らす。 */
internal fun openBufferedGifStream(
  context: Context,
  sourceUri: String,
  userAgent: String?,
  cacheUri: String?,
): WebResourceResponse? {
  val cachedPrefix = synchronized(gifPrefixCache) { gifPrefixCache[sourceUri]?.copyOf() }
  val request = Request.Builder().url(sourceUri).apply {
    if (!userAgent.isNullOrBlank()) header("User-Agent", userAgent)
    if (cachedPrefix != null) header("Range", "bytes=${cachedPrefix.size}-")
  }.build()
  val response = http1Client.newCall(request).execute()
  if (!response.isSuccessful) {
    response.close()
    throw IllegalStateException("GIFストリーム取得に失敗しました: HTTP ${response.code}")
  }
  try {
    val body = response.body ?: throw IllegalStateException("GIFストリーム応答が空です")
    val reusedPrefix = cachedPrefix?.takeIf { response.code == 206 } ?: ByteArray(0)
    val networkContentLength = body.contentLength()
    val expectedCacheBytes = networkContentLength.takeIf { it >= 0 }?.plus(reusedPrefix.size.toLong())
    val networkStream = body.byteStream()
    val buffered = ByteArrayOutputStream(minOf(GIF_STREAM_BUFFER_MAXIMUM_BYTES, 1024 * 1024)).apply {
      if (reusedPrefix.isNotEmpty()) write(reusedPrefix)
    }
    val chunk = ByteArray(64 * 1024)
    val sampleStartedAt = System.nanoTime()
    var networkBytesRead = 0
    var reachedEnd = false
    while (buffered.size() < GIF_STREAM_BUFFER_MAXIMUM_BYTES) {
      val state = inspectGifBuffer(buffered.toByteArray())
      if (state.durationMs >= GIF_STREAM_BUFFER_TARGET_MS && state.frameCount >= GIF_STREAM_BUFFER_MINIMUM_FRAMES) break
      val read = networkStream.read(chunk, 0, minOf(chunk.size, GIF_STREAM_BUFFER_MAXIMUM_BYTES - buffered.size()))
      if (read < 0) {
        reachedEnd = true
        break
      }
      buffered.write(chunk, 0, read)
      networkBytesRead += read
    }
    val bufferedBytes = buffered.toByteArray()
    if (!hasExpectedAnimatedImageHeader(bufferedBytes, "gif")) {
      throw IllegalStateException("GIFではない応答を受信しました")
    }
    val state = inspectGifBuffer(bufferedBytes)
    val sampleElapsedMs = (System.nanoTime() - sampleStartedAt) / 1_000_000
    Log.i(
      LOG_TAG,
      "prebuffered ${bufferedBytes.size} GIF bytes (${state.frameCount} frames, ${state.durationMs}ms) in ${sampleElapsedMs}ms",
    )
    val cacheTarget = cacheUri?.let { uri ->
      runCatching { validateCacheFile(context, uri) }
        .onFailure { Log.w(LOG_TAG, "GIF cache target rejected", it) }
        .getOrNull()
    }
    val downloadComplete = reachedEnd ||
      (expectedCacheBytes != null && bufferedBytes.size.toLong() >= expectedCacheBytes)
    if (
      cacheTarget != null &&
      shouldWaitForCompleteGif(
        state = state,
        totalBufferedBytes = bufferedBytes.size,
        networkBytesRead = networkBytesRead,
        elapsedMs = sampleElapsedMs,
        downloadComplete = downloadComplete,
      )
    ) {
      val tailBytes = estimateGifTailBytes(state, bufferedBytes.size)
      Log.i(LOG_TAG, "slow GIF stream detected; buffering until the last $tailBytes bytes")
      val preparedStream = prepareSlowGifStream(
        target = cacheTarget,
        bufferedBytes = bufferedBytes,
        remainingStream = networkStream,
        expectedBytes = expectedCacheBytes,
        tailBytes = tailBytes,
      )
      return WebResourceResponse("image/gif", null, preparedStream)
    }
    val fullStream = SequenceInputStream(ByteArrayInputStream(bufferedBytes), networkStream)
    val outputStream = cacheTarget?.let { target ->
      createAnimatedImageCacheInputStream(fullStream, target, expectedCacheBytes)
    } ?: fullStream
    return WebResourceResponse("image/gif", null, outputStream)
  } catch (error: Throwable) {
    response.close()
    throw error
  }
}

/** 冒頭の実測速度が再生時の消費速度を下回る場合だけ、全取得待ちへ切り替える。 */
private fun shouldWaitForCompleteGif(
  state: GifBufferState,
  totalBufferedBytes: Int,
  networkBytesRead: Int,
  elapsedMs: Long,
  downloadComplete: Boolean,
): Boolean {
  if (downloadComplete || state.durationMs <= 0 || totalBufferedBytes <= 0) return false
  if (elapsedMs < GIF_SLOW_NETWORK_MINIMUM_SAMPLE_MS || networkBytesRead < GIF_SLOW_NETWORK_MINIMUM_SAMPLE_BYTES) {
    return false
  }
  val networkBytesPerMs = networkBytesRead.toDouble() / elapsedMs
  val playbackBytesPerMs = totalBufferedBytes.toDouble() / state.durationMs
  return networkBytesPerMs < playbackBytesPerMs * GIF_SLOW_NETWORK_SAFETY_RATIO
}

/** 冒頭の平均フレームサイズから、再生開始後に取得してよい末尾バイト数を見積もる。 */
private fun estimateGifTailBytes(state: GifBufferState, totalBufferedBytes: Int): Long {
  if (state.frameCount <= 0 || totalBufferedBytes <= 0) return 0
  val averageFrameBytes = (totalBufferedBytes.toLong() + state.frameCount - 1) / state.frameCount
  return averageFrameBytes * GIF_SLOW_NETWORK_TAIL_FRAMES
}

/** 低速時は末尾数フレーム相当を残してディスクへ先読みし、残りだけ再生と並行取得する。 */
private fun prepareSlowGifStream(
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
      Log.i(LOG_TAG, "cached $totalBytes GIF bytes")
      return FileInputStream(completedFile)
    }
    Log.i(LOG_TAG, "starting playback with ${expectedBytes?.minus(totalBytes) ?: -1} GIF bytes remaining")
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

/** APNG/WebP/AVIFをWebViewへ流しながら、完了した原本だけをキャッシュとして確定する。 */
internal fun openAnimatedImageStream(
  context: Context,
  sourceUri: String,
  userAgent: String?,
  cacheUri: String?,
  mediaType: String,
  mimeType: String,
): WebResourceResponse {
  val request = Request.Builder().url(sourceUri).apply {
    if (!userAgent.isNullOrBlank()) header("User-Agent", userAgent)
  }.build()
  val response = http1Client.newCall(request).execute()
  if (!response.isSuccessful) {
    response.close()
    throw IllegalStateException("アニメーション画像の取得に失敗しました: HTTP ${response.code}")
  }
  try {
    val body = response.body ?: throw IllegalStateException("アニメーション画像の応答が空です")
    val source = body.byteStream()
    val header = readAtMost(source, ANIMATED_IMAGE_HEADER_MAXIMUM_BYTES)
    if (!hasExpectedAnimatedImageHeader(header, mediaType)) {
      throw IllegalStateException("${mediaType.uppercase()}ではない応答を受信しました")
    }
    val fullSource = SequenceInputStream(ByteArrayInputStream(header), source)
    val cacheTarget = cacheUri?.let { uri ->
      runCatching { validateCacheFile(context, uri) }
        .onFailure { Log.w(LOG_TAG, "animated image cache target rejected", it) }
        .getOrNull()
    }
    val stream = cacheTarget?.let {
      createAnimatedImageCacheInputStream(fullSource, it, body.contentLength().takeIf { size -> size >= 0 })
    } ?: fullSource
    return WebResourceResponse(mimeType, null, stream)
  } catch (error: Throwable) {
    response.close()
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
