/** 取得済み画像の一時ファイルを管理し、全長が揃ったときだけ原本キャッシュにする。 */
package expo.modules.androidanimatedimage

import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.io.InputStream

private val cacheWriteLock = Any()

/** 一時ファイルの長さを確認し、別の再生が先に確定した原本を保持する。 */
internal fun finalizeAnimatedImageCacheFile(
  temporary: File,
  target: File,
  expectedBytes: Long?,
  totalBytes: Long,
): File {
  if (expectedBytes != null && totalBytes != expectedBytes) {
    throw IOException("画像の取得サイズが一致しません: $totalBytes / $expectedBytes")
  }
  synchronized(cacheWriteLock) {
    if (target.isFile && target.length() > 0) {
      temporary.delete()
    } else if (!temporary.renameTo(target)) {
      throw IOException("画像キャッシュを確定できません")
    }
  }
  return target
}

/**
 * 再生へ返したバイトを一時ファイルに追記する。先読み済みのGIFには既存の一時ファイルと長さを渡す。
 * 書き込みに失敗しても一時ファイルだけを破棄し、元のストリームから再生を続ける。
 */
internal class AnimatedImageCacheInputStream(
  private val input: InputStream,
  private val target: File,
  private val expectedBytes: Long?,
  private val reportFailure: (Throwable) -> Unit,
  private val temporary: File = File(target.parentFile, "${target.name}.${System.nanoTime()}.part"),
  initialBytes: Long = 0,
) : InputStream() {
  private var cacheOutput: FileOutputStream? = FileOutputStream(temporary, initialBytes > 0)
  private var cachedBytes = initialBytes

  override fun read(): Int {
    val value = readFromSource { input.read() }
    if (value < 0) finishCache() else cacheBytes(1) { it.write(value) }
    return value
  }

  override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
    val count = readFromSource { input.read(buffer, offset, length) }
    if (count < 0) finishCache() else if (count > 0) cacheBytes(count) { it.write(buffer, offset, count) }
    return count
  }

  override fun skip(byteCount: Long): Long = discardInputBytes(this, byteCount)

  override fun available(): Int = input.available()

  override fun close() {
    abortCache()
    input.close()
  }

  /** 通信中に例外が出た場合は、呼び出し元のcloseを待たずに一時ファイルを破棄する。 */
  private inline fun readFromSource(read: () -> Int): Int =
    try {
      read()
    } catch (error: IOException) {
      abortCache()
      throw error
    }

  /** 長さが既知なら、到達した読み込み内で確定し、EOF通知を必要としない。 */
  private inline fun cacheBytes(count: Int, write: (FileOutputStream) -> Unit) {
    val output = cacheOutput ?: return
    try {
      write(output)
      cachedBytes += count
      if (expectedBytes != null && cachedBytes >= expectedBytes) finishCache()
    } catch (error: IOException) {
      abortCache()
      reportFailure(error)
    }
  }

  /** 長さ不一致・書き込み失敗時は一時ファイルを残さず、同じキャッシュを二重に確定しない。 */
  private fun finishCache() {
    val output = cacheOutput ?: return
    cacheOutput = null
    try {
      output.use { it.flush() }
      finalizeAnimatedImageCacheFile(temporary, target, expectedBytes, cachedBytes)
    } catch (error: IOException) {
      temporary.delete()
      reportFailure(error)
    }
  }

  /** 切断や途中での再生終了で、次回に使えない受信データを破棄する。 */
  private fun abortCache() {
    val output = cacheOutput ?: return
    cacheOutput = null
    runCatching { output.close() }
    temporary.delete()
  }
}
