package expo.modules.imagesafety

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

  /** モデルのネイティブ領域に色別の正規化値を直接書き込む。 */
  fun write(pixels: IntArray, table: FloatArray, target: FloatBuffer): Boolean =
    available && writeChannels(pixels, table, target)

  private external fun writeChannels(pixels: IntArray, table: FloatArray, target: FloatBuffer): Boolean
  private external fun releaseUnusedPages()
}
