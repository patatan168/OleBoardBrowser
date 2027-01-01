package expo.modules.imagesafety

import android.graphics.BitmapFactory
import com.github.penfeizhou.animation.apng.decode.APNGDecoder
import com.github.penfeizhou.animation.apng.decode.APNGParser
import com.github.penfeizhou.animation.avif.decode.AVIFDecoder
import com.github.penfeizhou.animation.decode.FrameSeqDecoder
import com.github.penfeizhou.animation.gif.decode.GifDecoder
import com.github.penfeizhou.animation.loader.FileLoader
import com.github.penfeizhou.animation.webp.decode.WebPDecoder
import com.github.penfeizhou.animation.webp.decode.WebPParser
import java.io.File
import java.util.concurrent.locks.ReentrantReadWriteLock
import kotlin.concurrent.withLock
import kotlin.concurrent.write

/** 拡張子のないGlideキャッシュも内容で識別する。巨大な連続画像は判定不能にする。 */
internal fun sampleImage(
  file: File, buffers: SafetyBuffers, decodeLock: ReentrantReadWriteLock, parallel: Boolean,
): List<SafetyInput> {
  val decoder = file.inputStream().use { stream ->
    val bytes = buffers.decodeScratch
    val header = String(bytes, 0, stream.read(bytes, 0, 32).coerceAtLeast(0), Charsets.ISO_8859_1)
    animationDecoder(file.path, header) ?: run {
      val lock = if (parallel) decodeLock.readLock() else decodeLock.writeLock()
      return lock.withLock {
        stream.channel.position(0)
        listOf(SafetyInput(decodeSample(stream, buffers), buffers, deferCenter = true))
      }
    }
  }
  return decodeLock.write { sampleAnimation(file, buffers, decoder) }
}

private fun animationDecoder(path: String, header: String): (() -> FrameSeqDecoder<*, *>)? =
  when {
    header.startsWith("GIF8") -> { -> GifDecoder(FileLoader(path), null) }
    header.startsWith("\u0089PNG") && APNGParser.isAPNG(path) -> { -> APNGDecoder(FileLoader(path), null) }
    header.startsWith("RIFF") && WebPParser.isAWebP(path) -> { -> WebPDecoder(FileLoader(path), null) }
    header.startsWith("ftyp", 4) && header.contains("avis") -> { -> AVIFDecoder(FileLoader(path), null) }
    else -> null
  }

/** 複数場面を合成するデコーダーの作業領域は1件分に抑える。 */
private fun sampleAnimation(
  file: File, buffers: SafetyBuffers, decoder: () -> FrameSeqDecoder<*, *>,
): List<SafetyInput> {
  val path = file.path
  val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
  BitmapFactory.decodeFile(path, options)
  require(file.length() <= 32L * 1024 * 1024 && options.outWidth.toLong() * options.outHeight <= 4_194_304)
  val first = decoder()
  val bounds = first.bounds
  val area = bounds.width().toLong() * bounds.height()
  val count = first.frameCount
  require(area in 1..4_194_304 && count > 0)
  // 差分形式では指定位置まで順に合成する。総画素数とフレーム数を制限する。
  val last = minOf(count - 1, 119, (48_000_000L / area).toInt() - 1)
  val indices = listOf(0, last / 2, last).distinct()
  return indices.map { index ->
    val reader = if (index == 0) first else decoder()
    try {
      reader.bounds
      SafetyInput(requireNotNull(reader.getFrameBitmap(index)), buffers)
    } finally {
      reader.stop()
    }
  }
}
