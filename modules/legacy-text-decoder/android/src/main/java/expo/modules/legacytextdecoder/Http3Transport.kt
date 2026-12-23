/** 掲示板・画像で共有するHTTP/3通信と、HTTP/1.1相性回避用の接続を管理する。 */
package expo.modules.legacytextdecoder

import android.content.Context
import android.util.Log
import java.io.File
import java.io.IOException
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import okhttp3.Call
import okhttp3.EventListener
import okhttp3.Interceptor
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.internal.connection.RealCall
import okhttp3.internal.http.BridgeInterceptor
import okhttp3.internal.http.RealInterceptorChain
import okhttp3.internal.http.RetryAndFollowUpInterceptor
import org.chromium.net.CronetEngine

/** プロセス共通のHTTP/3接続とキャッシュを所有し、Callの中断を直ちに通信へ伝える。 */
object Http3Transport {
  @Volatile private var engineProvider: (() -> CronetEngine?)? = null
  @Volatile private var imageEngineProvider: (() -> CronetEngine?)? = null
  private val activeCalls = ConcurrentHashMap<Call, () -> Unit>()
  internal val executor = Executors.newCachedThreadPool { task ->
    Thread(task, "ole-cronet").apply { isDaemon = true }
  }

  val cancellationListener = object : EventListener() {
    override fun canceled(call: Call) { activeCalls.remove(call)?.invoke() }
  }

  val interceptor: Interceptor = Http3Interceptor(
    Interceptor { chain -> CronetExchange(engineProvider!!.invoke()!!, chain).execute() },
    { engineProvider?.invoke() != null },
  )
  private val compatibleImageInterceptor: Interceptor = Http3Interceptor(
    Interceptor { chain -> CronetExchange(imageEngineProvider!!.invoke()!!, chain).execute() },
    { imageEngineProvider?.invoke() != null },
  )

  /** 画像保存にも共通のHTTP/3を使い、必要な配信元ではHTTP/2を避けてHTTP/1.1へ戻す。 */
  @JvmStatic
  fun createMediaClient(http1Fallback: Boolean = false): OkHttpClient =
    MediaResponseGuard.configure(OkHttpClient.Builder())
    .eventListener(cancellationListener)
    .apply {
      if (http1Fallback) protocols(listOf(okhttp3.Protocol.HTTP_1_1))
      addInterceptor(if (http1Fallback) compatibleImageInterceptor else interceptor)
    }.build()

  /** 組み込みCronetを最初の対象通信で初期化する。初期化不能時だけ従来通信を使う。 */
  fun install(context: Context) {
    val applicationContext = context.applicationContext
    val engine by lazy { createEngine(applicationContext, "http3-cache", true) }
    val imageEngine by lazy { createEngine(applicationContext, "http3-image-compat", false) }
    engineProvider = { engine }
    imageEngineProvider = { imageEngine }
  }

  /** HTTP/2の相性回避用エンジンだけ分離し、Alt-SvcとQUICの接続情報を保持する。 */
  private fun createEngine(context: Context, directory: String, http2: Boolean): CronetEngine? {
    try {
      val storage = File(context.cacheDir, directory)
      check(storage.isDirectory || storage.mkdirs()) { "Cannot create HTTP/3 cache" }
      return CronetEngine.Builder(context)
        .enableQuic(true).enableHttp2(http2).enableBrotli(true)
        .setStoragePath(storage.absolutePath)
        .enableHttpCache(if (http2) CronetEngine.Builder.HTTP_CACHE_DISK else CronetEngine.Builder.HTTP_CACHE_DISK_NO_HTTP,
          10L * 1024 * 1024)
        .build()
    } catch (error: Exception) {
      Log.w("OleHttp3", "HTTP/3 initialization failed; using standard transport", error)
      return null
    } catch (error: LinkageError) {
      Log.w("OleHttp3", "HTTP/3 native library unavailable; using standard transport", error)
      return null
    }
  }

  /** 登録と中断の競合を処理し、中断済みCallを送信しない。 */
  fun register(call: Call, cancel: () -> Unit) {
    activeCalls[call] = cancel
    if (call.isCanceled()) activeCalls.remove(call)?.invoke()
  }

  /** 前のリダイレクト応答の完了通知で、次の要求の中断先を消さない。 */
  fun release(call: Call, cancel: () -> Unit) { activeCalls.remove(call, cancel) }
}

/** Cookie・追従規則・後続Expo interceptorを保ち、ソケット通信だけをCronetへ替える。 */
internal class Http3Interceptor(
  private val transport: Interceptor,
  private val available: () -> Boolean = { true },
) : Interceptor {
  override fun intercept(chain: Interceptor.Chain): Response {
    if (!supports(chain.request())) return chain.proceed(chain.request())
    val call = chain.call() as RealCall
    val client = call.client
    // Cronetはredirect応答の本文を公開しない。manual/error指定では従来の本文も保持する。
    if (!client.followRedirects || !available()) return chain.proceed(chain.request())
    val position = client.interceptors.indexOf(this)
    check(position >= 0)
    // Expoはfactoryの後に圧縮・file URL interceptorを追加するため、それらも同じCallで通す。
    // OkHttpの固定依存バージョンの実装を再利用し、Cookieとリダイレクト規則を複製しない。
    val interceptors = client.interceptors.drop(position + 1) + listOf(
      RetryAndFollowUpInterceptor(client.newBuilder().retryOnConnectionFailure(false).build()),
      BridgeInterceptor(client.cookieJar),
      Interceptor { next ->
        val wire = next.request()
        val automaticGzip = chain.request().header("Accept-Encoding") == null &&
          wire.header("Accept-Encoding") == "gzip" &&
          supports(wire.newBuilder().removeHeader("Accept-Encoding").build())
        val response = if (supports(wire) || automaticGzip) transport.intercept(next)
          else executeStandard(client, next)
        // Cronet経由ではOkHttpのnetworkInterceptorsを通らない。
        if (MediaResponseGuard in client.networkInterceptors)
          MediaResponseGuard.suppressImmediateRetry(response)
        else response
      },
    )
    return RealInterceptorChain(call, interceptors, 0, null, chain.request(),
      chain.connectTimeoutMillis(), chain.readTimeoutMillis(), chain.writeTimeoutMillis())
      .proceed(chain.request())
  }

  /** 追従先がHTTP等へ変わった場合に、送信前に従来経路へ渡す。失敗後の再送はしない。 */
  private fun executeStandard(client: OkHttpClient, chain: Interceptor.Chain): Response {
    val builder = client.newBuilder()
    builder.interceptors().clear()
    lateinit var fallback: Call
    val cancel = { fallback.cancel() }
    builder.eventListener(object : EventListener() {
      override fun callEnd(call: Call) { Http3Transport.release(chain.call(), cancel) }
      override fun callFailed(call: Call, ioe: IOException) { Http3Transport.release(chain.call(), cancel) }
    })
    // リダイレクトとCookieは外側のOkHttp処理が担当する。
    fallback = builder.followRedirects(false).build().newCall(chain.request())
    Http3Transport.register(chain.call(), cancel)
    return try { fallback.execute() } catch (error: Exception) {
      Http3Transport.release(chain.call(), cancel)
      throw error
    }
  }

  companion object {
    /** Cronetが上書きするAccept-Encodingの指定と、非圧縮のバイト範囲を従来経路へ残す。 */
    internal fun supports(request: Request): Boolean {
      if (!request.url.isHttps || request.header("Range") != null || request.cacheControl.onlyIfCached) return false
      val encoding = request.header("Accept-Encoding") ?: return true
      return encoding.equals("zstd, br, gzip", ignoreCase = true)
    }
  }
}
