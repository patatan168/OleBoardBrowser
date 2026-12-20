package expo.modules.legacytextdecoder

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import android.util.Base64
import expo.modules.fetch.TransparentCompressionInterceptor
import java.io.File
import java.io.IOException
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ExecutionException
import java.util.concurrent.TimeUnit
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Request
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.SocketPolicy
import okio.Buffer
import okio.GzipSink
import okio.buffer
import org.chromium.net.CronetEngine
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith

/** 画面を開かずに、実Cronet・実ソケット・公開HTTP/3サーバーで通信契約を検証する。 */
@RunWith(AndroidJUnit4::class)
class Http3TransportInstrumentedTest {
  private lateinit var engine: CronetEngine
  private lateinit var directory: File
  private lateinit var client: OkHttpClient
  private val server = MockWebServer()

  @Before fun setUp() {
    val context = InstrumentationRegistry.getInstrumentation().targetContext
    directory = File(context.cacheDir, "http3-test-${System.nanoTime()}").apply { mkdirs() }
    engine = CronetEngine.Builder(context).enableQuic(true).enableHttp2(true).enableBrotli(true)
      .setStoragePath(directory.absolutePath)
      .enableHttpCache(CronetEngine.Builder.HTTP_CACHE_DISK, 1024 * 1024L).build()
    client = OkHttpClient.Builder().readTimeout(10, TimeUnit.SECONDS)
      .eventListener(Http3Transport.cancellationListener)
      .addInterceptor { chain -> CronetExchange(engine, chain).execute() }.build()
    server.start()
  }

  @After fun tearDown() {
    server.shutdown()
    engine.shutdown()
    directory.deleteRecursively()
  }

  @Test fun decodesGzipAndKeepsWireMetadataWithoutFalseProgress() {
    val text = "名前<>mail<>日時<>本文のストリーム<>題名\n".repeat(20000)
    val compressed = Buffer()
    GzipSink(compressed).buffer().use { it.writeUtf8(text) }
    val wireLength = compressed.size
    server.enqueue(MockResponse().setHeader("Content-Encoding", "gzip").setBody(compressed))
    client.newCall(Request.Builder().url(server.url("/board/dat/123.dat")).build()).execute().use { response ->
      assertNull(response.header("Content-Encoding"))
      assertNull(response.header("Content-Length"))
      assertEquals("gzip", response.header(DatTransferMetadata.ENCODING_HEADER))
      assertEquals(wireLength.toString(), response.header(DatTransferMetadata.LENGTH_HEADER))
      assertNull(response.header(DatTransferMetadata.ID_HEADER))
      assertEquals(text, response.body!!.string())
    }
    val request = server.takeRequest(5, TimeUnit.SECONDS)!!
    println("CRONET_ACCEPT_ENCODING=${request.getHeader("Accept-Encoding")}")
  }

  @Test fun brotliAndZstdPassThroughTheExpoCompressionPipeline() {
    val expected = "圧縮された掲示板本文の検証\n"
    val fixtures = mapOf(
      "br" to "ixOA5Zyn57iu44GV44KM44Gf5o6y56S65p2/5pys5paH44Gu5qSc6Ki8CgM=",
      "zstd" to "KLUv/SAoQQEA5Zyn57iu44GV44KM44Gf5o6y56S65p2/5pys5paH44Gu5qSc6Ki8Cg==",
    )
    val certificate = okhttp3.tls.HeldCertificate.Builder().addSubjectAlternativeName("localhost").build()
    org.chromium.net.X509Util.addTestRootCertificate(certificate.certificate.encoded)
    val trust = okhttp3.tls.HandshakeCertificates.Builder().addTrustedCertificate(certificate.certificate).build()
    var cronetRequests = 0
    val expo = OkHttpClient.Builder().sslSocketFactory(trust.sslSocketFactory(), trust.trustManager)
      .eventListener(Http3Transport.cancellationListener)
      .addInterceptor(Http3Interceptor(okhttp3.Interceptor { chain ->
        cronetRequests++
        CronetExchange(engine, chain).execute()
      }))
      .addInterceptor(TransparentCompressionInterceptor)
      .addNetworkInterceptor { chain -> DatTransferMetadata.annotateResponse(chain.proceed(chain.request()), "fixture") }
      .build()
    val secureServer = MockWebServer().apply {
      val tls = okhttp3.tls.HandshakeCertificates.Builder().heldCertificate(certificate).build()
      useHttps(tls.sslSocketFactory(), false)
      start()
    }
    try {
      for ((encoding, fixture) in fixtures) {
        println("CRONET_COMPRESSION_FIXTURE=$encoding")
        val bytes = Base64.decode(fixture, Base64.DEFAULT)
        secureServer.enqueue(MockResponse().setHeader("Content-Encoding", encoding).setBody(Buffer().write(bytes)))
        // 明示的な圧縮方式は従来経路へ渡し、Cronetの自動交渉と混同しない。
        val request = Request.Builder().url(secureServer.url("/board/dat/$encoding.dat"))
          .apply { if (encoding == "zstd") header("Accept-Encoding", "zstd") }.build()
        expo.newCall(request).execute().use {
          assertNull(it.header("Content-Encoding"))
          assertEquals(encoding, it.header(DatTransferMetadata.ENCODING_HEADER))
          assertEquals(bytes.size.toString(), it.header(DatTransferMetadata.LENGTH_HEADER))
          assertEquals(expected, it.body!!.string())
        }
      }
      assertEquals(1, cronetRequests)
    } finally {
      secureServer.shutdown()
      org.chromium.net.X509Util.clearTestRootCertificates()
    }
  }

  @Test fun expoImageLoaderUsesHttp3AndPreservesPngBytes() {
    val context = InstrumentationRegistry.getInstrumentation().targetContext
    DatTransferMetadata.install(context)
    val protocol = java.util.concurrent.atomic.AtomicReference<Protocol>()
    val images = DatTransferMetadata.createClient(null).newBuilder().readTimeout(20, TimeUnit.SECONDS)
      .addInterceptor { chain -> chain.proceed(chain.request()).also { protocol.set(it.protocol) } }.build()
    val url = "https://www.google.com/images/branding/googlelogo/2x/googlelogo_color_272x92dp.png"
    images.newCall(Request.Builder().url(url).header("Cache-Control", "no-cache").build()).execute().use {
      assertTrue(it.header("Alt-Svc")?.contains("h3") == true)
      it.body!!.bytes()
    }
    repeat(6) {
      val model = expo.modules.image.okhttp.GlideUrlWrapper(com.bumptech.glide.load.model.GlideUrl(url,
        com.bumptech.glide.load.model.LazyHeaders.Builder().addHeader("Cache-Control", "no-cache").build()))
      val data = expo.modules.image.okhttp.GlideUrlWrapperLoader(images)
        .buildLoadData(model, 1, 1, com.bumptech.glide.load.Options())!!
      val future = CompletableFuture<java.io.InputStream>()
      data.fetcher.loadData(com.bumptech.glide.Priority.NORMAL,
        object : com.bumptech.glide.load.data.DataFetcher.DataCallback<java.io.InputStream> {
          override fun onDataReady(input: java.io.InputStream?) { future.complete(requireNotNull(input)) }
          override fun onLoadFailed(error: Exception) { future.completeExceptionally(error) }
        })
      try {
        val bytes = future.get(20, TimeUnit.SECONDS).use { input -> input.readBytes() }
        assertArrayEquals(byteArrayOf(-119, 80, 78, 71, 13, 10, 26, 10), bytes.copyOf(8))
        println("IMAGE_HTTP3_NEGOTIATION=${protocol.get()},bytes=${bytes.size}")
        if (protocol.get() == Protocol.QUIC) return
      } finally { data.fetcher.cleanup() }
      Thread.sleep(400)
    }
    fail("Expo Image did not negotiate HTTP/3")
  }

  @Test fun usesNativeHttpCacheAndHonorsNoStore() {
    server.enqueue(MockResponse().setHeader("Cache-Control", "public, max-age=3600").setBody("cached"))
    val url = server.url("/board/dat/cached.dat")
    repeat(2) { index ->
      client.newCall(Request.Builder().url(url).build()).execute().use {
        assertEquals("cached", it.body!!.string())
        assertEquals(if (index == 0) "0" else "1", it.header(DatTransferMetadata.CACHE_HEADER))
      }
    }
    assertEquals(1, server.requestCount)
    repeat(2) { server.enqueue(MockResponse().setHeader("Cache-Control", "public, max-age=3600").setBody("fresh")) }
    repeat(2) {
      client.newCall(Request.Builder().url(server.url("/no-store")).header("Cache-Control", "no-store").build())
        .execute().use { assertEquals("fresh", it.body!!.string()) }
    }
    assertEquals(3, server.requestCount)
  }

  @Test fun cancelsWhileWaitingForHeadersAndDuringBody() {
    server.enqueue(MockResponse().setSocketPolicy(SocketPolicy.NO_RESPONSE))
    val headerCall = client.newCall(Request.Builder().url(server.url("/headers")).build())
    val result = CompletableFuture.supplyAsync { headerCall.execute() }
    assertNotNull(server.takeRequest(5, TimeUnit.SECONDS))
    headerCall.cancel()
    assertThrows(ExecutionException::class.java) { result.get(2, TimeUnit.SECONDS) }

    server.enqueue(MockResponse().setBody("ab").throttleBody(1, 3, TimeUnit.SECONDS))
    val bodyCall = client.newCall(Request.Builder().url(server.url("/body")).build())
    bodyCall.execute().use {
      assertEquals('a'.code.toByte(), it.body!!.source().readByte())
      bodyCall.cancel()
      assertThrows(IOException::class.java) { it.body!!.source().readByte() }
    }
  }

  @Test fun rangeAndIdentityUseStandardTransport() {
    server.enqueue(MockResponse().setResponseCode(206).setHeader("Content-Range", "bytes 3-5/6").setBody("def"))
    val standard = DatTransferMetadata.createClient(null)
    standard.newCall(Request.Builder().url(server.url("/board/dat/123.dat"))
      .header("Range", "bytes=3-").header("Accept-Encoding", "identity").build()).execute().use {
      assertEquals(206, it.code)
      assertEquals("bytes 3-5/6", it.header("Content-Range"))
      assertEquals("def", it.body!!.string())
    }
    val sent = server.takeRequest(5, TimeUnit.SECONDS)!!
    assertEquals("bytes=3-", sent.getHeader("Range"))
    assertEquals("identity", sent.getHeader("Accept-Encoding"))
  }

  /** 非ASCIIの応答ヘッダーでもOkHttpの非同期処理を落とさず、投稿を再送しない。 */
  @Test fun postWithNonAsciiResponseHeader() {
    val headers = okhttp3.Headers.Builder().addUnsafeNonAscii("X-Notice", "確認").build()
    server.enqueue(MockResponse().setHeaders(headers).setBody("ERROR"))
    val body = "MESSAGE=reply".toRequestBody("application/x-www-form-urlencoded; charset=Shift_JIS".toMediaType())
    val result = CompletableFuture<String>()
    client.newCall(Request.Builder().url(server.url("/test/bbs.cgi")).post(body).build()).enqueue(object : okhttp3.Callback {
      override fun onFailure(call: okhttp3.Call, e: IOException) { result.completeExceptionally(e) }
      override fun onResponse(call: okhttp3.Call, response: okhttp3.Response) {
        response.use { result.complete(it.header("X-Notice") + ":" + it.body!!.string()) }
      }
    })
    assertEquals("確認:ERROR", result.get(10, TimeUnit.SECONDS))
    assertEquals(1, server.requestCount)
  }

  @Test fun postsExactBytesAndDoesNotReplayALostResponse() {
    val bytes = byteArrayOf(110, 97, 109, 101, 61, -126, -96)
    server.enqueue(MockResponse().setBody("accepted")
      .addHeader("Set-Cookie", "first=1; Path=/").addHeader("Set-Cookie", "second=2; Path=/"))
    val body = bytes.toRequestBody("application/x-www-form-urlencoded; charset=Shift_JIS".toMediaType())
    val request = Request.Builder().url(server.url("/post")).post(body).build()
    client.newCall(request).execute().use {
      assertEquals("accepted", it.body!!.string())
      assertEquals(2, it.headers.values("Set-Cookie").size)
    }
    val received = server.takeRequest(5, TimeUnit.SECONDS)!!
    assertEquals("POST", received.method)
    assertArrayEquals(bytes, received.body.readByteArray())
    assertEquals("application/x-www-form-urlencoded; charset=Shift_JIS", received.getHeader("Content-Type"))
    server.enqueue(MockResponse().setSocketPolicy(SocketPolicy.DISCONNECT_AFTER_REQUEST))
    assertThrows(IOException::class.java) { client.newCall(request).execute() }
    assertEquals(2, server.requestCount)
  }

  @Test fun negotiatesHttp3ThroughTheApplicationInterceptor() {
    val log = File(InstrumentationRegistry.getInstrumentation().targetContext.cacheDir, "http3-netlog.json")
    engine.startNetLogToFile(log.absolutePath, false)
    try {
      val quic = OkHttpClient.Builder().readTimeout(20, TimeUnit.SECONDS)
        .eventListener(Http3Transport.cancellationListener)
        .addInterceptor(Http3Interceptor(okhttp3.Interceptor { chain -> CronetExchange(engine, chain).execute() }))
        .build()
      // trace自体はAlt-Svcを返さない。通常ページの広告を学習してから同じoriginで確認する。
      quic.newCall(Request.Builder().url("https://cloudflare-quic.com/").build()).execute().use {
        assertTrue(it.header("Alt-Svc")?.contains("h3") == true)
        it.body!!.string()
      }
      val results = mutableListOf<String>()
      repeat(6) {
        quic.newCall(Request.Builder().url("https://cloudflare-quic.com/cdn-cgi/trace").build()).execute().use { response ->
          val trace = response.body!!.string()
          val version = trace.lineSequence().firstOrNull { line -> line.startsWith("http=") }
          results.add("${response.protocol}:$version")
          println("HTTP3_NEGOTIATION=${results.last()}")
          if (response.protocol == Protocol.QUIC && version == "http=http/3") return
        }
        Thread.sleep(400)
      }
      fail("HTTP/3 was not observed: $results")
    } finally { engine.stopNetLog() }
  }
}
