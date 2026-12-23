package expo.modules.androidanimatedimage

import java.io.IOException
import java.net.SocketTimeoutException
import java.util.concurrent.TimeUnit
import okhttp3.Call
import okhttp3.Response
import okio.AsyncTimeout

/** 再取得の接続・転送先の変更・最初の本文受信に共通の期限を設ける。 */
internal class PreviewDownload(
  private val maximumBytes: Int,
  private val allowUnknownSize: Boolean,
  // 長押し判定と画面更新を含めて約5秒で失敗を表示できるようにする。
  private val firstByteTimeoutMs: Long = 4_500L,
) {
  /** GETの応答でサイズを確認し、先頭バイトの受信後は通常の読み取りタイムアウトだけを使う。 */
  fun open(call: Call): Response {
    val deadline = object : AsyncTimeout() {
      override fun timedOut() = call.cancel()
    }
    deadline.timeout(firstByteTimeoutMs, TimeUnit.MILLISECONDS)
    deadline.enter()
    try {
      val response = call.execute()
      try {
        if (!response.isSuccessful) throw IOException("画像取得に失敗しました: HTTP ${response.code}")
        val body = response.body ?: throw IOException("画像応答が空です")
        val length = body.contentLength()
        if (maximumBytes > 0) {
          if (length < 0 && !allowUnknownSize) throw IOException("サイズ不明の画像は取得しない設定です")
          if (length > maximumBytes) throw IOException("画像が取得サイズ上限を超えています")
        }
        if (!body.source().request(1)) throw IOException("画像応答が空です")
        if (deadline.exit()) throw SocketTimeoutException("画像の受信開始がタイムアウトしました")
        return response
      } catch (error: Throwable) {
        response.close()
        throw error
      }
    } finally {
      deadline.exit()
    }
  }
}
