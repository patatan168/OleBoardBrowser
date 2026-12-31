package expo.modules.imagesafety

import android.content.res.AssetManager
import java.io.DataInputStream
import java.io.IOException
import java.nio.channels.FileChannel

private const val MODEL = "image-safety-xs.onnx"

/** 非圧縮のモデルはAPK内の該当範囲だけをマップし、モデル全体のヒープコピーを省く。 */
internal fun loadSafetyClassifier(assets: AssetManager): SafetyClassifier {
  val mapped = try {
    assets.openFd(MODEL).use { asset ->
      asset.createInputStream().use { stream ->
        stream.channel.map(FileChannel.MapMode.READ_ONLY, asset.startOffset, asset.length)
      }
    }
  } catch (_: IOException) {
    // 圧縮されたアセットはファイル記述子を取得できない。
    null
  }
  if (mapped != null) return SafetyClassifier(mapped)

  val bytes = assets.open(MODEL).use { stream ->
    val model = ByteArray(stream.available())
    DataInputStream(stream).readFully(model)
    check(stream.read() == -1)
    model
  }
  return SafetyClassifier(bytes)
}
