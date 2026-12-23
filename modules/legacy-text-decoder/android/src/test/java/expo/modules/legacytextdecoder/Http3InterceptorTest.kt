package expo.modules.legacytextdecoder

import java.io.IOException
import okhttp3.Cookie
import okhttp3.CookieJar
import okhttp3.HttpUrl
import okhttp3.Interceptor
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.*
import org.junit.Test

/** 実際のOkHttp Callを通し、通信基盤を替えてもCookieとリダイレクトの契約を保つ。 */
class Http3InterceptorTest {
  private fun response(request: Request, code: Int = 200) = Response.Builder()
    .request(request).protocol(Protocol.QUIC).code(code).message("fixture")
    .body("body".toResponseBody()).build()

  @Test fun routesOnlyCompatibleRequests() {
    for (url in listOf("https://example.test/", "http://example.test/")) {
      val request = Request.Builder().url(url).build()
      assertEquals(url.startsWith("https:"), Http3Interceptor.supports(request))
      for (header in listOf("Range" to "bytes=4-", "Accept-Encoding" to "identity", "Accept-Encoding" to "gzip", "Cache-Control" to "only-if-cached")) {
        assertFalse(Http3Interceptor.supports(request.newBuilder().header(header.first, header.second).build()))
      }
    }
    assertTrue(Http3Interceptor.supports(Request.Builder().url("https://example.test/")
      .header("Accept-Encoding", "zstd, br, gzip").post("body".toRequestBody()).build()))
  }

  @Test fun mediaClientsShareStallTimeoutAndKeepHttp1Compatibility() {
    val compatible = Http3Transport.createMediaClient(http1Fallback = true)
    val normal = Http3Transport.createMediaClient()
    assertEquals(listOf(Protocol.HTTP_1_1), compatible.protocols)
    assertEquals(listOf(Protocol.HTTP_2, Protocol.HTTP_1_1), normal.protocols)
    for (client in listOf(compatible, normal)) {
      assertEquals(5_000, client.connectTimeoutMillis)
      assertEquals(5_000, client.readTimeoutMillis)
      assertEquals(0, client.callTimeoutMillis)
    }
  }

  @Test fun sharedClientConfigurationPreservesOverallTimeoutAndAvoidsDuplicateInterceptors() {
    val builder = OkHttpClient.Builder().callTimeout(27, java.util.concurrent.TimeUnit.SECONDS)
    val client = MediaResponseGuard.configure(MediaResponseGuard.configure(builder)).build()
    assertEquals(27_000, client.callTimeoutMillis)
    assertEquals(5_000, client.connectTimeoutMillis)
    assertEquals(5_000, client.readTimeoutMillis)
    assertEquals(1, client.networkInterceptors.count { it === MediaResponseGuard })
  }

  @Test fun mediaDoesNotResendServiceUnavailableEvenWithZeroRetryAfter() {
    for (delay in listOf("0", "00", "10")) {
      var requests = 0
      val router = Http3Interceptor(Interceptor { chain ->
        requests++
        response(chain.request(), 503).newBuilder().header("Retry-After", delay).build()
      })
      val client = OkHttpClient.Builder().addInterceptor(router).addNetworkInterceptor(MediaResponseGuard).build()
      client.newCall(Request.Builder().url("https://example.test/a.mp4").build()).execute().use {
        assertEquals(503, it.code)
        assertEquals(1, requests)
        if (delay == "10") assertEquals(delay, it.header("Retry-After"))
      }
    }
  }

  @Test fun lateCompletionDoesNotRemoveTheNextRequestCancellation() {
    val call = OkHttpClient().newCall(Request.Builder().url("https://example.test/").build())
    var canceled = false
    val previous: () -> Unit = {}
    Http3Transport.register(call, previous)
    Http3Transport.register(call) { canceled = true }
    Http3Transport.release(call, previous)
    Http3Transport.cancellationListener.canceled(call)
    assertTrue(canceled)
  }

  @Test fun runsLaterApplicationInterceptorsAndHonorsManualRedirects() {
    val requests = mutableListOf<Request>()
    val router = Http3Interceptor(Interceptor { error("Manual redirects must keep the standard response body") })
    val client = OkHttpClient.Builder().followRedirects(false).addInterceptor(router)
      .addInterceptor { chain -> chain.proceed(chain.request().newBuilder().header("X-After-Router", "yes").build()) }
      .addInterceptor { chain ->
        requests.add(chain.request())
        response(chain.request(), 302).newBuilder().header("Location", "/next").build()
      }
      .build()
    client.newCall(Request.Builder().url("https://example.test/").build()).execute().use {
      assertEquals(302, it.code)
      assertEquals("yes", requests.single().header("X-After-Router"))
      assertEquals("body", it.body!!.string())
    }
  }

  @Test fun savesRedirectCookiesAndRemovesCrossOriginAuthorization() {
    val requests = mutableListOf<Request>()
    val cookies = mutableMapOf<String, List<Cookie>>()
    val jar = object : CookieJar {
      override fun saveFromResponse(url: HttpUrl, values: List<Cookie>) { cookies[url.host] = values }
      override fun loadForRequest(url: HttpUrl) = cookies[url.host] ?: emptyList()
    }
    val client = OkHttpClient.Builder().cookieJar(jar).addInterceptor(Http3Interceptor(Interceptor { chain ->
      val request = chain.request()
      requests.add(request)
      when (requests.size) {
        1 -> response(request, 302).newBuilder().header("Location", "/cookie")
          .addHeader("Set-Cookie", "session=first; Path=/; Secure")
          .addHeader("Set-Cookie", "other=second; Path=/; Secure").build()
        2 -> response(request, 302).newBuilder().header("Location", "https://other.test/end").build()
        else -> response(request)
      }
    })).build()
    client.newCall(Request.Builder().url("https://example.test/").header("Authorization", "secret").build()).execute().use {
      assertEquals("https://other.test/end", it.request.url.toString())
      assertEquals("session=first; other=second", requests[1].header("Cookie"))
      assertNull(requests[2].header("Cookie"))
      assertNull(requests[2].header("Authorization"))
    }
  }

  @Test fun doesNotReplayFailedPosts() {
    var count = 0
    val client = OkHttpClient.Builder().addInterceptor(Http3Interceptor(Interceptor {
      count++
      throw IOException("response lost after upload")
    })).build()
    assertThrows(IOException::class.java) {
      client.newCall(Request.Builder().url("https://example.test/post").post("post".toRequestBody()).build()).execute()
    }
    assertEquals(1, count)
  }

  @Test fun followsPost303AsGetAndKeeps307Body() {
    for (code in listOf(303, 307)) {
      val requests = mutableListOf<Request>()
      val client = OkHttpClient.Builder().addInterceptor(Http3Interceptor(Interceptor { chain ->
        requests.add(chain.request())
        if (requests.size == 1) response(chain.request(), code).newBuilder().header("Location", "/end").build()
        else response(chain.request())
      })).build()
      client.newCall(Request.Builder().url("https://example.test/post").post("post".toRequestBody()).build()).execute().close()
      assertEquals(if (code == 303) "GET" else "POST", requests.last().method)
      assertEquals(if (code == 303) null else "post", requests.last().body?.let { body -> okio.Buffer().also { body.writeTo(it) }.readUtf8() })
    }
  }

  @Test fun rejectsRedirectLoops() {
    var count = 0
    val client = OkHttpClient.Builder().addInterceptor(Http3Interceptor(Interceptor { chain ->
      count++
      response(chain.request(), 302).newBuilder().header("Location", "/loop").build()
    })).build()
    assertThrows(java.net.ProtocolException::class.java) {
      client.newCall(Request.Builder().url("https://example.test/loop").build()).execute()
    }
    assertEquals(21, count)
  }
}
