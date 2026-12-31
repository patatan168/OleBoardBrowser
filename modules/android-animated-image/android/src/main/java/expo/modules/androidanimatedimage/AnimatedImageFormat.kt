/** ネットワークやAndroid表示から独立した形式判定と、消費済み先頭データの記録。 */
package expo.modules.androidanimatedimage

import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.FilterInputStream
import java.io.InputStream
import java.io.SequenceInputStream


/** 判定で消費した先頭データだけを、後続のRange再開に使える範囲で保持する。 */
internal class PrefixRecordingInputStream(input: InputStream, private val maximumBytes: Int) : FilterInputStream(input) {
  private val output = ByteArrayOutputStream(minOf(maximumBytes, 256 * 1024))
  private var consumedBytes = 0
  var exceededLimit = false
    private set

  override fun read(): Int {
    if (consumedBytes >= maximumBytes) {
      exceededLimit = true
      return -1
    }
    val value = super.read()
    if (value >= 0) {
      output.write(value)
      consumedBytes += 1
    }
    return value
  }

  override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
    if (length == 0) return 0
    if (consumedBytes >= maximumBytes) {
      exceededLimit = true
      return -1
    }
    val permittedLength = minOf(length, maximumBytes - consumedBytes)
    val count = super.read(buffer, offset, permittedLength)
    if (count > 0) {
      output.write(buffer, offset, count)
      consumedBytes += count
    }
    return count
  }

  override fun skip(byteCount: Long): Long = discardInputBytes(this, byteCount)

  fun prefix(): ByteArray = output.toByteArray()
}

/** GIF/APNG/WebP/AVIFのシグネチャから各構造を解析する。 */
internal fun inspectAnimatedImageFormat(input: InputStream): String? {
  val header = readExactly(input, 12) ?: return null
  val fullInput = SequenceInputStream(ByteArrayInputStream(header), input)
  return when {
    header.startsWithAscii("GIF87a") || header.startsWithAscii("GIF89a") -> inspectGifAnimation(fullInput)
    header.copyOfRange(0, 8).contentEquals(PNG_SIGNATURE) -> inspectPngAnimation(fullInput)
    header.startsWithAscii("RIFF") && header.copyOfRange(8, 12).startsWithAscii("WEBP") -> inspectWebpAnimation(fullInput)
    header.copyOfRange(4, 8).startsWithAscii("ftyp") -> inspectAvifAnimation(fullInput)
    else -> null
  }
}

/** GIFは画像記述子を2つ確認したときだけアニメーションとみなす。 */
private fun inspectGifAnimation(input: InputStream): String? {
  val header = readExactly(input, 13) ?: return null
  if (!header.startsWithAscii("GIF87a") && !header.startsWithAscii("GIF89a")) return null
  // 色テーブルの上限は768バイト、サブブロックの上限は255バイト。走査中は同じ領域を使う。
  val buffer = ByteArray(768)
  val packed = header[10].toInt() and 0xff
  if (packed and 0x80 != 0 && !skipExactly(input, 3L * (1 shl ((packed and 0x07) + 1)), buffer)) return null
  var frames = 0
  while (true) {
    when (input.read()) {
      0x21 -> {
        if (input.read() < 0 || !skipGifSubBlocks(input, buffer)) return null
      }
      0x2c -> {
        val descriptor = readExactly(input, 9) ?: return null
        val localPacked = descriptor[8].toInt() and 0xff
        if (localPacked and 0x80 != 0 && !skipExactly(input, 3L * (1 shl ((localPacked and 0x07) + 1)), buffer)) return null
        if (input.read() < 0 || !skipGifSubBlocks(input, buffer)) return null
        frames += 1
        if (frames >= 2) return "gif"
      }
      0x3b, -1 -> return null
      else -> return null
    }
  }
}

/** PNGは最初のIDATより前にあるacTLのフレーム数を確認する。 */
private fun inspectPngAnimation(input: InputStream): String? {
  if (readExactly(input, 8)?.contentEquals(PNG_SIGNATURE) != true) return null
  while (true) {
    val lengthBytes = readExactly(input, 4) ?: return null
    val length = readBigEndianUInt32(lengthBytes)
    if (length > MAX_INSPECT_CHUNK_BYTES) return null
    val type = readExactly(input, 4)?.toString(Charsets.US_ASCII) ?: return null
    if (type == "acTL") {
      if (length < 8) return null
      val frameCount = readBigEndianUInt32(readExactly(input, 4) ?: return null)
      if (!skipExactly(input, length - 4 + 4)) return null
      return if (frameCount > 1) "apng" else null
    }
    if (type == "IDAT") return null
    if (!skipExactly(input, length + 4)) return null
  }
}

/** WebPはVP8XのアニメーションフラグまたはANIM/ANMFチャンクを確認する。 */
private fun inspectWebpAnimation(input: InputStream): String? {
  val header = readExactly(input, 12) ?: return null
  if (!header.startsWithAscii("RIFF") || !header.copyOfRange(8, 12).startsWithAscii("WEBP")) return null
  while (true) {
    val typeBytes = readExactly(input, 4) ?: return null
    val type = typeBytes.toString(Charsets.US_ASCII)
    val length = readLittleEndianUInt32(readExactly(input, 4) ?: return null)
    if (length > MAX_INSPECT_CHUNK_BYTES) return null
    if (type == "ANIM" || type == "ANMF") return "webp"
    if (type == "VP8X") {
      if (length < 1) return null
      val flags = input.read()
      if (flags < 0) return null
      if (flags and 0x02 != 0) return "webp"
      return null
    } else if (type == "VP8 " || type == "VP8L") {
      return null
    } else if (!skipExactly(input, length + (length and 1))) return null
  }
}

/** AVIFはftypに画像シーケンスブランドavisがある場合だけアニメーションとみなす。 */
private fun inspectAvifAnimation(input: InputStream): String? {
  val size = readBigEndianUInt32(readExactly(input, 4) ?: return null)
  if (size < 16 || size > MAX_INSPECT_CHUNK_BYTES) return null
  if (readExactly(input, 4)?.toString(Charsets.US_ASCII) != "ftyp") return null
  if (size % 4L != 0L) return null
  var animated = false
  var offset = 8L
  while (offset < size) {
    val brand = readExactly(input, 4) ?: return null
    // major_brandの次の4バイトはminor_versionで、互換ブランドではない。
    if (offset != 12L && brand.startsWithAscii("avis")) animated = true
    offset += 4
  }
  return if (animated) "avif" else null
}

/** 必要な長さを読み、途中で終端に達した場合はnullを返す。 */
internal fun readExactly(input: InputStream, length: Int): ByteArray? {
  val bytes = ByteArray(length)
  var offset = 0
  while (offset < length) {
    val count = input.read(bytes, offset, length - offset)
    if (count < 0) return null
    offset += count
  }
  return bytes
}

/** 記録・キャッシュされるバイトも取りこぼさないよう、skipではなくreadで読み飛ばす。 */
internal fun discardInputBytes(input: InputStream, byteCount: Long, scratch: ByteArray? = null): Long {
  if (byteCount <= 0) return 0
  val buffer = scratch ?: ByteArray(minOf(32 * 1024L, byteCount).toInt())
  var remaining = byteCount
  while (remaining > 0) {
    val count = input.read(buffer, 0, minOf(buffer.size.toLong(), remaining).toInt())
    if (count < 0) break
    remaining -= count
  }
  return byteCount - remaining
}

/** 指定の長さより先にEOFへ達した場合はfalseを返す。 */
private fun skipExactly(input: InputStream, length: Long, scratch: ByteArray? = null): Boolean =
  discardInputBytes(input, length, scratch) == length

/** GIF画像・拡張データのサブブロックを、終端の0バイトまで消費する。 */
private fun skipGifSubBlocks(input: InputStream, scratch: ByteArray): Boolean {
  while (true) {
    val length = input.read()
    if (length < 0) return false
    if (length == 0) return true
    if (!skipExactly(input, length.toLong(), scratch)) return false
  }
}

private fun readBigEndianUInt32(bytes: ByteArray): Long =
  bytes.fold(0L) { value, byte -> (value shl 8) or (byte.toLong() and 0xff) }

private fun readLittleEndianUInt32(bytes: ByteArray): Long =
  bytes.indices.fold(0L) { value, index -> value or ((bytes[index].toLong() and 0xff) shl (index * 8)) }

private val PNG_SIGNATURE = byteArrayOf(0x89.toByte(), 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)
private const val MAX_INSPECT_CHUNK_BYTES = 256L * 1024L * 1024L

/** リダイレクト先のHTMLなどを画像として渡さないよう、実データの基本形式を確認する。 */
internal fun hasExpectedAnimatedImageHeader(bytes: ByteArray, mediaType: String): Boolean = when (mediaType) {
  "gif" -> bytes.startsWithAscii("GIF87a") || bytes.startsWithAscii("GIF89a")
  "apng" -> bytes.size >= PNG_SIGNATURE.size && bytes.copyOfRange(0, PNG_SIGNATURE.size).contentEquals(PNG_SIGNATURE)
  "webp" -> bytes.startsWithAscii("RIFF") &&
    bytes.size >= 12 && bytes.copyOfRange(8, 12).startsWithAscii("WEBP")
  "avif" -> {
    if (bytes.size < 16 || !bytes.copyOfRange(4, 8).startsWithAscii("ftyp")) {
      false
    } else {
      val end = minOf(bytes.size.toLong(), readBigEndianUInt32(bytes.copyOfRange(0, 4))).toInt()
      (8..end - 4 step 4).any { offset ->
        offset != 12 && (bytes.matchesTag(offset, "avif") || bytes.matchesTag(offset, "avis"))
      }
    }
  }
  else -> false
}

/** バイナリ先頭のASCIIシグネチャを、文字列変換せず照合する。 */
internal fun ByteArray.startsWithAscii(value: String): Boolean {
  if (size < value.length) return false
  return value.indices.all { index -> this[index].toInt() and 0xff == value[index].code }
}
