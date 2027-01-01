package expo.modules.imagesafety

import android.content.res.AssetManager
import android.os.Build
import android.os.SharedMemory
import android.system.ErrnoException
import java.io.FileInputStream
import java.io.IOException
import java.nio.ByteBuffer
import java.nio.ByteOrder

private const val MODEL = "image-safety-xs.ort"
private const val INPUT_BYTES = 3 * 224 * 224 * Float.SIZE_BYTES

/** 先頭の入力と後続の読み取り専用モデルは重ならない。ORT が参照する間は元の領域を保持する。 */
internal class SafetyModel(private val storage: ByteBuffer, private val unmap: (ByteBuffer) -> Unit) : AutoCloseable {
  val input = storage.duplicate().apply { limit(INPUT_BYTES) }.order(ByteOrder.nativeOrder()).asFloatBuffer()
  val bytes = storage.duplicate().apply { position(INPUT_BYTES) }.slice()
  private var closed = false

  override fun close() {
    if (closed) return
    closed = true
    unmap(storage)
  }
}

/** API 27 以降は GC を待たずに返せる領域を使用し、利用できない環境は直接バッファで代替する。 */
private fun allocateModel(length: Long): SafetyModel {
  require(length in 1..(Int.MAX_VALUE - INPUT_BYTES).toLong())
  val size = INPUT_BYTES + length.toInt()
  if (Build.VERSION.SDK_INT >= 27) {
    try {
      val storage = SharedMemory.create("image-safety", size).use { it.mapReadWrite() }
      return SafetyModel(storage) { SharedMemory.unmap(it) }
    } catch (_: ErrnoException) {
      // 共有メモリを確保できない端末でも判定を継続する。
    }
  }
  return SafetyModel(ByteBuffer.allocateDirect(size)) {}
}

/** 読み込みやセッション作成に失敗した場合も領域を残さない。 */
private inline fun createClassifier(length: Long, read: (ByteBuffer) -> Unit): SafetyClassifier {
  val model = allocateModel(length)
  try {
    read(model.bytes)
    check(!model.bytes.hasRemaining())
    model.bytes.flip()
    return SafetyClassifier(model)
  } catch (failure: Throwable) {
    model.close()
    throw failure
  }
}

/** 非圧縮の APK から最終バッファへ直接読み込み、モデル全体の一時コピーを作らない。 */
internal fun loadSafetyClassifier(assets: AssetManager): SafetyClassifier {
  val asset = try {
    assets.openFd(MODEL)
  } catch (_: IOException) {
    null
  }
  if (asset != null) return asset.use {
    createClassifier(asset.length) { bytes ->
      FileInputStream(asset.fileDescriptor).use { stream ->
        while (bytes.hasRemaining()) check(stream.channel.read(bytes, asset.startOffset + bytes.position()) > 0)
      }
    }
  }
  // 圧縮アセットでは全体の ByteArray を確保せず、一定量ずつ展開する。
  return assets.open(MODEL).use { stream ->
    createClassifier(stream.available().toLong()) { bytes ->
      val chunk = ByteArray(32 * 1024)
      while (bytes.hasRemaining()) {
        val count = stream.read(chunk)
        check(count > 0)
        bytes.put(chunk, 0, count)
      }
      check(stream.read() == -1)
    }
  }
}
