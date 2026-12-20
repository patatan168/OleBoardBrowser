/** Cronetの応答・中断・圧縮転送情報をOkHttpへ接続する。 */
package expo.modules.legacytextdecoder

import java.io.IOException
import java.io.InterruptedIOException
import java.net.SocketTimeoutException
import java.nio.ByteBuffer
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ExecutionException
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import okhttp3.Headers
import okhttp3.Interceptor
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import okio.Source
import okio.Timeout
import okio.buffer
import org.chromium.net.CronetEngine
import org.chromium.net.CronetException
import org.chromium.net.UrlRequest
import org.chromium.net.UrlResponseInfo
import org.chromium.net.UploadDataProvider
import org.chromium.net.UploadDataSink
import org.chromium.net.ExperimentalUrlRequest

/** Cronetの非同期通信を、先読みを制限したOkHttp本文ストリームへ接続する。 */
internal class CronetExchange(
  private val engine: CronetEngine,
  private val chain: Interceptor.Chain,
) : UrlRequest.Callback() {
  private val headers = CompletableFuture<UrlResponseInfo>()
  private val lock = Any()
  private var pendingRead: CompletableFuture<ByteBuffer?>? = null
  private var failure: IOException? = null
  private var completed = false
  private var redirected = false
  private lateinit var request: UrlRequest
  private val startedAt = System.currentTimeMillis()
  private val cancellation: () -> Unit = { cancel() }

  /** POST本文を一度だけ渡して開始し、応答ヘッダー到着後は本文を消費者の要求で読む。 */
  fun execute(): Response {
    val original = chain.request()
    val builder = engine.newUrlRequestBuilder(original.url.toString(), this, Http3Transport.executor)
      .setHttpMethod(original.method)
    // Cronetは要求のCache-Controlだけではno-storeを保証しないため、APIでもキャッシュを無効にする。
    if (original.cacheControl.noCache || original.cacheControl.noStore) builder.disableCache()
    for ((name, value) in original.headers) {
      if (!name.equals("Accept-Encoding", true) && !name.equals("Connection", true) &&
        !name.equals("Host", true) && !name.equals("Content-Length", true) && !name.equals("Transfer-Encoding", true)) {
        builder.addHeader(name, value)
      }
    }
    original.body?.let { body ->
      val bytes = Buffer().also { body.writeTo(it) }.readByteArray()
      if (original.header("Content-Type").isNullOrBlank()) {
        builder.addHeader("Content-Type", body.contentType()?.toString() ?: "application/octet-stream")
      }
      // 応答喪失後にCronet自身が同じPOSTを再送しないよう、本文の巻き戻しを禁止する。
      builder.setUploadDataProvider(SingleAttemptUpload(bytes), Http3Transport.executor)
      (builder as? ExperimentalUrlRequest.Builder)?.setIdempotency(ExperimentalUrlRequest.Builder.NOT_IDEMPOTENT)
    }
    request = builder.build()
    Http3Transport.register(chain.call(), cancellation)
    try {
      if (chain.call().isCanceled()) throw IOException("Canceled")
      request.start()
      return response(await(headers))
    } catch (error: Exception) {
      cancel()
      throw error
    }
  }

  override fun onResponseStarted(request: UrlRequest, info: UrlResponseInfo) { headers.complete(info) }

  override fun onRedirectReceived(request: UrlRequest, info: UrlResponseInfo, newLocationUrl: String) {
    // Cronetで自動追従するとCookieやAuthorizationの扱いを迂回するため、OkHttpへ応答を戻す。
    synchronized(lock) { completed = true; redirected = true }
    headers.complete(info)
    request.cancel()
    Http3Transport.release(chain.call(), cancellation)
  }

  override fun onReadCompleted(request: UrlRequest, info: UrlResponseInfo, buffer: ByteBuffer) {
    buffer.flip()
    synchronized(lock) { pendingRead?.complete(buffer) }
  }

  override fun onSucceeded(request: UrlRequest, info: UrlResponseInfo) {
    synchronized(lock) { completed = true; pendingRead?.complete(null) }
    Http3Transport.release(chain.call(), cancellation)
  }

  override fun onFailed(request: UrlRequest, info: UrlResponseInfo?, error: CronetException) {
    fail(IOException("HTTP request failed", error))
  }

  override fun onCanceled(request: UrlRequest, info: UrlResponseInfo?) {
    synchronized(lock) { if (completed) return }
    fail(IOException("Canceled"))
  }

  /** 中断通知でヘッダー待ちと本文待ちの両方を解除する。ポーリングは行わない。 */
  private fun fail(error: IOException) {
    synchronized(lock) {
      failure = error
      headers.completeExceptionally(error)
      pendingRead?.completeExceptionally(error)
    }
    Http3Transport.release(chain.call(), cancellation)
  }

  private fun cancel() {
    fail(IOException("Canceled"))
    request.cancel()
  }

  /** 受信値の非ASCII文字は保持し、不正なヘッダーは通信失敗として呼び出し元へ返す。 */
  private fun readResponseHeaders(entries: List<Map.Entry<String, String>>): Headers {
    val builder = Headers.Builder()
    for ((name, value) in entries) {
      // OkHttpのaddは送信用のASCII検査を行い、非同期受信中に例外が漏れるとプロセスが終了する。
      // addUnsafeNonAsciiでも名前は検査される。値の改行と制御文字はここで拒否する。
      if (value.any { (it < ' ' && it != '\t') || it == '\u007f' }) {
        throw IOException("Invalid HTTP response header value")
      }
      try {
        builder.addUnsafeNonAscii(name, value)
      } catch (_: IllegalArgumentException) {
        throw IOException("Invalid HTTP response header name")
      }
    }
    return builder.build()
  }

  /** Cronetが展開した本文のヘッダーを整え、圧縮前のDATサイズを別に保持する。 */
  private fun response(info: UrlResponseInfo): Response {
    val raw = readResponseHeaders(info.allHeadersAsList)
    val encoding = raw["Content-Encoding"]
    val decoded = encoding?.lowercase()?.split(',')?.all {
      it.trim() in setOf("gzip", "x-gzip", "deflate", "br")
    } == true
    val responseHeaders = raw.newBuilder().apply {
      if (decoded) { removeAll("Content-Encoding"); removeAll("Content-Length") }
    }.build()
    val empty = chain.request().method == "HEAD" || info.httpStatusCode in listOf(204, 205, 304) || redirected
    val contentLength = if (decoded) -1L else raw["Content-Length"]?.toLongOrNull() ?: -1L
    val body = if (empty) {
      synchronized(lock) { completed = true }
      request.cancel()
      Http3Transport.release(chain.call(), cancellation)
      ByteArray(0).toResponseBody()
    } else object : ResponseBody() {
      private val stream = responseSource().buffer()
      override fun contentType() = raw["Content-Type"]?.toMediaTypeOrNull()
      override fun contentLength() = contentLength
      override fun source() = stream
    }
    val protocol = when {
      info.negotiatedProtocol.startsWith("h3") || info.negotiatedProtocol.contains("quic", true) -> Protocol.QUIC
      info.negotiatedProtocol == "h2" -> Protocol.HTTP_2
      else -> Protocol.HTTP_1_1
    }
    val response = Response.Builder().request(chain.request()).protocol(protocol)
      .code(info.httpStatusCode).message(info.httpStatusText).headers(responseHeaders).body(body)
      .sentRequestAtMillis(startedAt).receivedResponseAtMillis(System.currentTimeMillis()).build()
    return DatTransferMetadata.annotateDecodedResponse(response, encoding ?: "identity",
      raw["Content-Length"]?.toLongOrNull(), info.wasCached())
  }

  /** 1要求につき32KiBだけ保持し、次の読み取りが必要になるまでCronetを進めない。 */
  private fun responseSource(): Source = object : Source {
    private val readBuffer = ByteBuffer.allocateDirect(32 * 1024)
    private var current: ByteBuffer? = null
    private var closed = false
    override fun read(sink: Buffer, byteCount: Long): Long {
      check(!closed) { "closed" }
      require(byteCount >= 0)
      if (byteCount == 0L) return 0
      synchronized(lock) { failure?.let { throw it } }
      if (current?.hasRemaining() != true) {
        val result = synchronized(lock) {
          failure?.let { throw it }
          if (completed) return -1
          CompletableFuture<ByteBuffer?>().also { pendingRead = it }
        }
        readBuffer.clear()
        request.read(readBuffer)
        current = await(result) ?: return -1
      }
      val bytes = current!!
      val count = minOf(byteCount, bytes.remaining().toLong()).toInt()
      val previousLimit = bytes.limit()
      bytes.limit(bytes.position() + count)
      sink.write(bytes)
      bytes.limit(previousLimit)
      return count.toLong()
    }
    override fun timeout() = Timeout.NONE
    override fun close() { if (!closed) { closed = true; cancel() } }
  }

  /** Javaの待機例外を通信の例外へ戻し、スレッド中断状態を保持する。 */
  private fun <T> await(future: CompletableFuture<T>): T = try {
    val timeout = chain.readTimeoutMillis()
    if (timeout == 0) future.get() else future.get(timeout.toLong(), TimeUnit.MILLISECONDS)
  } catch (error: ExecutionException) {
    throw (error.cause as? IOException ?: IOException(error.cause))
  } catch (error: InterruptedException) {
    Thread.currentThread().interrupt()
    cancel()
    throw InterruptedIOException("Interrupted").apply { initCause(error) }
  } catch (error: TimeoutException) {
    cancel()
    throw SocketTimeoutException("Read timed out")
  }
}

/** 明示的な307等の追従は新しい要求で扱い、同じ通信内の本文再送は拒否する。 */
private class SingleAttemptUpload(private val bytes: ByteArray) : UploadDataProvider() {
  private var offset = 0
  override fun getLength(): Long = bytes.size.toLong()

  override fun read(sink: UploadDataSink, buffer: ByteBuffer) {
    val count = minOf(buffer.remaining(), bytes.size - offset)
    buffer.put(bytes, offset, count)
    offset += count
    sink.onReadSucceeded(false)
  }

  override fun rewind(sink: UploadDataSink) {
    sink.onRewindError(IOException("Request body replay is disabled"))
  }
}
