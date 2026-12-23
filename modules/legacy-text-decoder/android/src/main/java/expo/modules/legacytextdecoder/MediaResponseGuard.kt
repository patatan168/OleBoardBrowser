package expo.modules.legacytextdecoder

import java.util.concurrent.TimeUnit
import okhttp3.Interceptor
import okhttp3.OkHttpClient
import okhttp3.Response

/** OkHttpが503とRetry-After: 0の組み合わせを受けてアプリへの通知前に再送するのを防ぐ。 */
object MediaResponseGuard : Interceptor {
  private const val STALL_TIMEOUT_SECONDS = 5L

  /** 画像表示・動画再生・保存で接続と受信停止の期限を共有し、転送全体の期限は継承する。 */
  fun configure(builder: OkHttpClient.Builder): OkHttpClient.Builder = builder
    .connectTimeout(STALL_TIMEOUT_SECONDS, TimeUnit.SECONDS)
    .readTimeout(STALL_TIMEOUT_SECONDS, TimeUnit.SECONDS)
    .apply { if (MediaResponseGuard !in networkInterceptors()) addNetworkInterceptor(MediaResponseGuard) }

  override fun intercept(chain: Interceptor.Chain): Response =
    suppressImmediateRetry(chain.proceed(chain.request()))

  internal fun suppressImmediateRetry(response: Response): Response {
    if (response.code != 503) return response
    val delay = response.header("Retry-After") ?: return response
    if (delay.isEmpty() || !delay.all { it == '0' }) return response
    return response.newBuilder().removeHeader("Retry-After").build()
  }
}
