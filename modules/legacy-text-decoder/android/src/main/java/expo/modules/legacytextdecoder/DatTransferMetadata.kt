package expo.modules.legacytextdecoder

import android.content.Context
import com.facebook.react.modules.network.OkHttpClientFactory
import com.facebook.react.modules.network.OkHttpClientProvider
import okhttp3.Interceptor
import okhttp3.Cache
import okhttp3.OkHttpClient
import okhttp3.Response
import okhttp3.ResponseBody.Companion.asResponseBody
import okio.ForwardingSource
import okio.Buffer
import okio.buffer
import java.util.UUID
import java.util.concurrent.atomic.AtomicLong

/** Expoの透過展開より前のDAT転送情報を、本文・Cookie・要求を変更せずJSへ渡す。 */
object DatTransferMetadata {
  internal const val TOKEN_HEADER = "X-Ole-Dat-Transfer-Token"
  internal const val ENCODING_HEADER = "X-Ole-Dat-Transfer-Encoding"
  internal const val LENGTH_HEADER = "X-Ole-Dat-Transfer-Length"
  internal const val ID_HEADER = "X-Ole-Dat-Transfer-Id"
  internal const val CACHE_HEADER = "X-Ole-Dat-Transfer-Cache"
  private val processToken = UUID.randomUUID().toString()
  @Volatile
  private var installed = false
  private class Progress(val expectedLength: Long?) {
    val received = AtomicLong()
    @Volatile var ended = false
  }
  private val progressById = LinkedHashMap<String, Progress>()

  /** 同じプロセスの通信経路で付加した情報だけを判別する。未導入なら空文字を返す。 */
  val token: String get() = if (installed) processToken else ""

  /** 直近64応答の進捗だけを返し、未読本文や過去の通信を無制限に保持しない。 */
  internal fun progress(id: String): Map<String, Any>? {
    val value = synchronized(progressById) { progressById[id] } ?: return null
    val received = value.received.get()
    return mapOf(
      "receivedByteLength" to received,
      "complete" to (value.ended || (value.expectedLength != null && received >= value.expectedLength))
    )
  }

  /** MainApplication起動時に一度だけ、標準のCookie・キャッシュ設定を持つ通信へ組み込む。 */
  @JvmStatic
  fun install(context: Context) {
    if (installed) return
    val applicationContext = context.applicationContext
    Http3Transport.install(applicationContext)
    // RNとExpo Fetchは別clientを作るため、同じディスクを開くCacheだけ共有する。
    // CookieJarContainerはclientごとに標準builderから作り、破棄時の相互干渉を避ける。
    val httpCache = OkHttpClientProvider.createClientBuilder(applicationContext).build().cache
    OkHttpClientProvider.setOkHttpClientFactory(OkHttpClientFactory { createClient(httpCache) })
    installed = true
  }

  /** ディスクキャッシュだけを共有し、標準のCookie所有者と無期限の通信設定を維持する。 */
  internal fun createClient(httpCache: Cache?): OkHttpClient =
    OkHttpClientProvider.createClientBuilder().cache(httpCache)
      .eventListener(Http3Transport.cancellationListener)
      .addInterceptor(Http3Transport.interceptor)
      .addInterceptor(Interceptor { chain ->
        annotateCachedResponse(chain.proceed(chain.request()), processToken)
      })
      .addNetworkInterceptor(Interceptor { chain ->
        annotateResponse(chain.proceed(chain.request()), processToken)
      })
      .build()

  /** Cronetの展開済み本文へ、圧縮前の応答情報を付ける。展開後の進捗を転送量と混同しない。 */
  internal fun annotateDecodedResponse(response: Response, encoding: String, length: Long?, cached: Boolean): Response {
    if (response.request.method != "GET" || !response.request.url.encodedPath.endsWith(".dat")) return response
    return response.newBuilder()
      .header(TOKEN_HEADER, processToken)
      .header(ENCODING_HEADER, encoding)
      .header(CACHE_HEADER, if (cached) "1" else "0")
      .removeHeader(ID_HEADER)
      .removeHeader(LENGTH_HEADER)
      .apply { if (cached) header(LENGTH_HEADER, "0") else if (length != null && length >= 0) header(LENGTH_HEADER, length.toString()) }
      .build()
  }

  /** HTTPキャッシュの本文に304の転送情報を混ぜず、過去の受信IDも使わない。 */
  internal fun annotateCachedResponse(response: Response, token: String): Response {
    val cached = response.cacheResponse ?: return response
    if (response.networkResponse != null && response.networkResponse?.code != 304) return response
    if (response.request.method != "GET" || !response.request.url.encodedPath.endsWith(".dat")) return response
    return response.newBuilder()
      .header(TOKEN_HEADER, token)
      .header(ENCODING_HEADER, cached.header("Content-Encoding") ?: "identity")
      .header(LENGTH_HEADER, "0")
      .header(CACHE_HEADER, "1")
      .removeHeader(ID_HEADER)
      .build()
  }

  /** 実際にGETで届いたDATの圧縮方式・長さだけを記録し、元の応答本文をそのまま返す。 */
  internal fun annotateResponse(response: Response, token: String): Response {
    if (response.request.method != "GET" || !response.request.url.encodedPath.endsWith(".dat")) return response
    val builder = response.newBuilder()
      .header(TOKEN_HEADER, token)
      .header(ENCODING_HEADER, response.header("Content-Encoding") ?: "identity")
      .header(CACHE_HEADER, "0")
      .removeHeader(LENGTH_HEADER)
    val length = response.header("Content-Length")?.toLongOrNull()
    if (length != null && length >= 0) builder.header(LENGTH_HEADER, length.toString())
    val body = response.body ?: return builder.removeHeader(ID_HEADER).build()
    val id = UUID.randomUUID().toString()
    // chunkedなどでContent-Lengthが転送境界を表さない場合は、実際のbody framingに従う。
    val progress = Progress(body.contentLength().takeIf { it >= 0 })
    synchronized(progressById) {
      progressById[id] = progress
      while (progressById.size > 64) progressById.remove(progressById.keys.first())
    }
    val source = object : ForwardingSource(body.source()) {
      override fun read(sink: Buffer, byteCount: Long): Long {
        val count = super.read(sink, byteCount)
        if (count < 0) progress.ended = true else progress.received.addAndGet(count)
        return count
      }
    }.buffer()
    builder.header(ID_HEADER, id).body(source.asResponseBody(body.contentType(), body.contentLength()))
    return builder.build()
  }
}
