package expo.modules.androidanimatedimage

/** 受信済みのGIFを末尾から追記して検査し、完結した画像ブロックだけを数える。 */
internal class GifFrameScanner(private val firstOnly: Boolean = false) : AnimationFrames() {
  private var offset = 0
  private var subBlocks = false
  private var imageData = false
  private var delayMs = 100
  var firstFrameEnd: Int? = null
    private set

  /** 同じGIFの先頭からlimitバイトを参照する。次回は未読のブロック長から再開する。 */
  override fun scan(bytes: ByteArray, limit: Int) {
    if (offset == 0) {
      if (limit < 13 || (!bytes.startsWithAscii("GIF87a") && !bytes.startsWithAscii("GIF89a"))) return
      offset = 13 + colorTableSize(bytes[10])
    }
    while (offset < limit) {
      if (subBlocks) {
        val length = bytes[offset++].toInt() and 0xff
        if (length != 0) {
          offset += length
          continue
        }
        subBlocks = false
        if (imageData) {
          completeFrame(delayMs.toLong())
          delayMs = 100
          if (firstOnly) {
            firstFrameEnd = offset
            return
          }
        }
        continue
      }
      when (bytes[offset].toInt() and 0xff) {
        0x21 -> {
          if (offset + 2 > limit) return
          if (!firstOnly && (bytes[offset + 1].toInt() and 0xff) == 0xf9) {
            if (offset + 8 > limit || bytes[offset + 2].toInt() != 4) return
            val delay = (bytes[offset + 4].toInt() and 0xff) or ((bytes[offset + 5].toInt() and 0xff) shl 8)
            delayMs = maxOf(20, delay * 10)
          }
          offset += 2
          imageData = false
        }
        0x2c -> {
          if (offset + 10 > limit) return
          // 画像記述子、ローカル色テーブル、LZW最小コードサイズを飛ばす。
          offset += 11 + colorTableSize(bytes[offset + 9])
          imageData = true
        }
        else -> return
      }
      subBlocks = true
    }
  }

  private fun colorTableSize(packed: Byte): Int =
    if (packed.toInt() and 0x80 == 0) 0 else 3 * (1 shl ((packed.toInt() and 7) + 1))
}

/** サムネイルに切り出せる最初の完全なフレームの直後を返す。 */
internal fun findFirstGifFrameEnd(bytes: ByteArray): Int? =
  GifFrameScanner(firstOnly = true).apply { scan(bytes, bytes.size) }.firstFrameEnd
