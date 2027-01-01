package expo.modules.imagesafety

import android.content.res.AssetFileDescriptor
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

/** APK 内の読み取り専用領域と、その領域だけを解放する処理。 */
internal class SafetyMapping(val bytes: ByteBuffer, val release: () -> Unit)

/** 入力とモデルの領域を、ORT が参照し終わるまで保持する。 */
internal class SafetyModel(
  private val storage: ByteBuffer,
  private val mapped: SafetyMapping? = null,
  private val unmap: (ByteBuffer) -> Unit,
) : AutoCloseable {
  val input = storage.duplicate().apply { limit(INPUT_BYTES) }.order(ByteOrder.nativeOrder()).asFloatBuffer()
  val bytes = mapped?.bytes ?: storage.duplicate().apply { position(INPUT_BYTES) }.slice()
  private var closed = false

  override fun close() {
    if (closed) return
    closed = true
    try {
      unmap(storage)
    } finally {
      mapped?.release()
    }
  }
}

/** API 27 以降は GC を待たずに返せる領域を使用し、利用できない環境は直接バッファで代替する。 */
private fun allocateModel(length: Int, mapped: SafetyMapping?): SafetyModel {
  val size = if (mapped == null) INPUT_BYTES + length else INPUT_BYTES
  if (Build.VERSION.SDK_INT >= 27) {
    try {
      val storage = SharedMemory.create("image-safety", size).use { it.mapReadWrite() }
      return SafetyModel(storage, mapped) { SharedMemory.unmap(it) }
    } catch (_: ErrnoException) {
      // 共有メモリを確保できない端末でも判定を継続する。
    }
  }
  return SafetyModel(ByteBuffer.allocateDirect(size), mapped) {}
}

/** 読み込みやセッション作成に失敗した場合も領域を残さない。 */
private inline fun createClassifier(
  length: Long, lowRam: Boolean, asset: AssetFileDescriptor? = null, read: (ByteBuffer) -> Unit,
): SafetyClassifier {
  require(length in 1..(Int.MAX_VALUE - INPUT_BYTES).toLong())
  val mapped = asset?.let { SafetyNative.mapModel(it.parcelFileDescriptor.fd, it.startOffset, length.toInt()) }
  val model = try {
    allocateModel(length.toInt(), mapped)
  } catch (failure: Throwable) {
    mapped?.release()
    throw failure
  }
  try {
    if (mapped == null) {
      read(model.bytes)
      check(!model.bytes.hasRemaining())
      model.bytes.flip()
    }
    return SafetyClassifier(model, lowRam)
  } catch (failure: Throwable) {
    model.close()
    throw failure
  }
}

/** 非圧縮のモデルは APK から直接参照し、利用できない場合のみバッファへ読み込む。 */
internal fun loadSafetyClassifier(assets: AssetManager, lowRam: Boolean): SafetyClassifier {
  val asset = try {
    assets.openFd(MODEL)
  } catch (_: IOException) {
    null
  }
  if (asset != null) return asset.use {
    createClassifier(asset.length, lowRam, asset) { bytes ->
      FileInputStream(asset.fileDescriptor).use { stream ->
        while (bytes.hasRemaining()) check(stream.channel.read(bytes, asset.startOffset + bytes.position()) > 0)
      }
    }
  }
  // 圧縮アセットでは全体の ByteArray を確保せず、一定量ずつ展開する。
  return assets.open(MODEL).use { stream ->
    createClassifier(stream.available().toLong(), lowRam) { bytes ->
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
