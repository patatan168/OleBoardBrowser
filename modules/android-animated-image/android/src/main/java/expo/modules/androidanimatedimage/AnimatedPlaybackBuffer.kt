package expo.modules.androidanimatedimage

import java.io.ByteArrayOutputStream

internal const val STREAM_BUFFER_MAXIMUM_BYTES = 2 * 1024 * 1024
private const val BUFFER_TARGET_MS = 1500
private const val BUFFER_MINIMUM_FRAMES = 6
private const val SLOW_NETWORK_TAIL_FRAMES = 6
private const val MINIMUM_SAMPLE_MS = 350
private const val MINIMUM_SAMPLE_BYTES = 32 * 1024
private const val NETWORK_SAFETY_RATIO = 1.25

/** 追記されたバイト列のうち、完結したフレームだけを再生時間へ加算する。 */
internal abstract class AnimationFrames {
  var durationMs = 0L
    private set
  var frameCount = 0
    private set

  protected fun completeFrame(delayMs: Long) {
    durationMs += maxOf(20L, delayMs)
    frameCount++
  }

  abstract fun scan(bytes: ByteArray, limit: Int)
}

/** WebViewに渡す先頭データを保持し、再生開始と低速時の追加先読みを全形式で判定する。 */
internal class AnimatedPlaybackBuffer(mediaType: String) : ByteArrayOutputStream(64 * 1024) {
  val frames = when (mediaType) {
    "gif" -> GifFrameScanner()
    "apng" -> PngFrameScanner()
    "webp" -> WebpFrameScanner()
    "avif" -> AvifFrameScanner()
    else -> error("未対応のアニメーション形式: $mediaType")
  }

  override fun write(bytes: ByteArray, offset: Int, length: Int) {
    super.write(bytes, offset, length)
    frames.scan(buf, count)
  }

  fun ready(): Boolean = frames.durationMs >= BUFFER_TARGET_MS && frames.frameCount >= BUFFER_MINIMUM_FRAMES

  /** 通信速度が再生による消費速度を下回る場合だけ、ディスクで追加の受信を待つ。 */
  fun shouldPrebuffer(networkBytes: Int, elapsedMs: Long, complete: Boolean): Boolean {
    if (complete || networkBytes < MINIMUM_SAMPLE_BYTES || elapsedMs < MINIMUM_SAMPLE_MS) return false
    // 先頭2MiBで大きなフレームや索引が完結しない場合は、実測時間だけで低速を判定する。
    if (frames.durationMs == 0L) return size() >= STREAM_BUFFER_MAXIMUM_BYTES && elapsedMs >= BUFFER_TARGET_MS
    return networkBytes.toDouble() / elapsedMs < size().toDouble() / frames.durationMs * NETWORK_SAFETY_RATIO
  }

  /** 並行取得する末尾は平均6フレーム分まで。枚数が不明なら完了まで待つ。 */
  fun estimatedTailBytes(): Long {
    val count = frames.frameCount
    if (count == 0) return 0
    return ((size().toLong() + count - 1) / count) * SLOW_NETWORK_TAIL_FRAMES
  }
}

/** 呼び出し元が長さを検証済みのチャンク名を、文字列の生成なしで照合する。 */
internal fun ByteArray.matchesTag(offset: Int, tag: String): Boolean =
  tag.indices.all { this[offset + it].toInt() == tag[it].code }

internal fun ByteArray.uint(offset: Int, length: Int = 4, littleEndian: Boolean = false): Long {
  var value = 0L
  for (i in 0 until length) {
    val index = if (littleEndian) offset + length - 1 - i else offset + i
    value = (value shl 8) or (this[index].toLong() and 255)
  }
  return value
}

/** APNGでは一枚が複数のデータチャンクに分かれるため、次の制御チャンクか終端で確定する。 */
private class PngFrameScanner : AnimationFrames() {
  private var offset = 8
  private var delayMs: Long? = null
  private var hasData = false

  override fun scan(bytes: ByteArray, limit: Int) {
    while (offset + 12 <= limit) {
      val length = bytes.uint(offset)
      val end = offset + 12L + length
      if (end > limit) return
      val tag = offset + 4
      val control = bytes.matchesTag(tag, "fcTL")
      if (control || bytes.matchesTag(tag, "IEND")) {
        if (hasData) delayMs?.let(::completeFrame)
        delayMs = null
        hasData = false
        if (!control || length != 26L) return
        val numerator = bytes.uint(offset + 28, 2)
        val denominator = bytes.uint(offset + 30, 2)
        delayMs = numerator * 1000 / (if (denominator == 0L) 100 else denominator)
      } else if (bytes.matchesTag(tag, "IDAT") || bytes.matchesTag(tag, "fdAT")) {
        hasData = true
      }
      offset = end.toInt()
    }
  }
}

/** WebPではANMFの24ビットの表示時間と偶数境界のパディングを使う。 */
private class WebpFrameScanner : AnimationFrames() {
  private var offset = 12

  override fun scan(bytes: ByteArray, limit: Int) {
    while (offset + 8 <= limit) {
      val size = bytes.uint(offset + 4, littleEndian = true)
      val end = offset + 8L + size + (size and 1)
      if (end > limit) return
      if (size >= 16 && bytes.matchesTag(offset, "ANMF")) {
        completeFrame(bytes.uint(offset + 20, 3, littleEndian = true))
      }
      offset = end.toInt()
    }
  }
}
