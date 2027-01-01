package expo.modules.imagesafety

import java.nio.ByteBuffer
import java.nio.FloatBuffer

/** 同梱 JNI が利用できない環境では Kotlin の入力変換と通常の解放に戻す。 */
internal object SafetyNative {
  private val available = try {
    System.loadLibrary("image_safety_heap")
    true
  } catch (_: UnsatisfiedLinkError) {
    false
  }

  fun trim() {
    if (available) releaseUnusedPages()
  }

  /** モデルの先頭が8バイト境界にない場合やマッピングに失敗した場合は通常の読み込みに戻す。 */
  fun mapModel(fd: Int, offset: Long, length: Int): SafetyMapping? {
    if (!available) return null
    val data = mapAsset(fd, offset, length) ?: return null
    return SafetyMapping(data.asReadOnlyBuffer()) { unmapAsset(data) }
  }

  private external fun mapAsset(fd: Int, offset: Long, length: Int): ByteBuffer?
  private external fun unmapAsset(buffer: ByteBuffer)

  /** モデルのネイティブ領域に色別の正規化値を直接書き込む。 */
  fun write(pixels: IntArray, table: FloatArray, target: FloatBuffer): Boolean =
    available && writeChannels(pixels, table, target)

  private external fun writeChannels(pixels: IntArray, table: FloatArray, target: FloatBuffer): Boolean
  private external fun releaseUnusedPages()
}
