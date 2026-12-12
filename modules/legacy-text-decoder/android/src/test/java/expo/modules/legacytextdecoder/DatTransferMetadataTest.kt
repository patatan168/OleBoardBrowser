package expo.modules.legacytextdecoder

import okhttp3.Request
import okhttp3.Cache
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okhttp3.ResponseBody.Companion.asResponseBody
import okio.Buffer
import okhttp3.Protocol
import org.junit.Assert.assertEquals
import org.junit.Assert.assertSame
import org.junit.Assert.assertNotSame
import org.junit.Test

class DatTransferMetadataTest {
  @Test
  fun recordsCronetWireLengthWithoutClaimingDecodedProgressIsWireProgress() {
    val decoded = response("/board/dat/123.dat").newBuilder()
      .removeHeader("Content-Encoding").removeHeader("Content-Length")
      .header(DatTransferMetadata.ID_HEADER, "untrusted").build()
    val annotated = DatTransferMetadata.annotateDecodedResponse(decoded, "br", 123L, false)
    assertEquals("br", annotated.header(DatTransferMetadata.ENCODING_HEADER))
    assertEquals("123", annotated.header(DatTransferMetadata.LENGTH_HEADER))
    assertEquals("0", annotated.header(DatTransferMetadata.CACHE_HEADER))
    assertEquals(null, annotated.header(DatTransferMetadata.ID_HEADER))
    assertSame(decoded.body, annotated.body)
    val cached = DatTransferMetadata.annotateDecodedResponse(decoded, "br", 123L, true)
    assertEquals("0", cached.header(DatTransferMetadata.LENGTH_HEADER))
    assertEquals("1", cached.header(DatTransferMetadata.CACHE_HEADER))
  }

  @Test
  fun sharesOnlyTheDiskCacheAcrossReactNativeAndExpoClients() {
    val directory = java.nio.file.Files.createTempDirectory("dat-transfer-cache").toFile()
    val cache = Cache(directory, 1024)
    try {
      val reactNative = DatTransferMetadata.createClient(cache)
      val expo = DatTransferMetadata.createClient(cache)
      assertSame(cache, reactNative.cache)
      assertSame(cache, expo.cache)
      assertNotSame(reactNative.cookieJar, expo.cookieJar)
      for (client in listOf(reactNative, expo)) {
        assertEquals(0, client.connectTimeoutMillis)
        assertEquals(0, client.readTimeoutMillis)
        assertEquals(0, client.writeTimeoutMillis)
      }
    } finally {
      cache.close()
      directory.deleteRecursively()
    }
  }

  private fun response(path: String, method: String = "GET"): Response = Response.Builder()
    .request(Request.Builder().url("https://example.test$path").method(method, null).build())
    .protocol(Protocol.HTTP_2)
    .code(200)
    .message("OK")
    .header("Content-Encoding", "gzip")
    .header("Content-Length", "123")
    .header("Set-Cookie", "fixture=value; Path=/")
    .header(DatTransferMetadata.TOKEN_HEADER, "untrusted")
    .header(DatTransferMetadata.LENGTH_HEADER, "999")
    .body("compressed-fixture".toResponseBody())
    .build()

  @Test
  fun recordsWireHeadersAndPreservesBodyRequestAndCookies() {
    val original = response("/board/dat/123.dat?query=value")
    val annotated = DatTransferMetadata.annotateResponse(original, "current")
    assertEquals("current", annotated.header(DatTransferMetadata.TOKEN_HEADER))
    assertEquals("gzip", annotated.header(DatTransferMetadata.ENCODING_HEADER))
    assertEquals("123", annotated.header(DatTransferMetadata.LENGTH_HEADER))
    assertEquals(original.body?.contentType(), annotated.body?.contentType())
    assertEquals(original.body?.contentLength(), annotated.body?.contentLength())
    assertEquals("compressed-fixture", annotated.body?.string())
    assertSame(original.request, annotated.request)
    assertEquals(original.header("Set-Cookie"), annotated.header("Set-Cookie"))
    assertEquals(original.header("Content-Encoding"), annotated.header("Content-Encoding"))
    assertEquals(original.header("Content-Length"), annotated.header("Content-Length"))
  }

  @Test
  fun reportsConsumedWireBytesAndCompletionWithoutReadingAhead() {
    val original = response("/board/dat/123.dat").newBuilder().header("Content-Length", "18").build()
    val annotated = DatTransferMetadata.annotateResponse(original, "current")
    val id = annotated.header(DatTransferMetadata.ID_HEADER)!!
    assertEquals(0L, DatTransferMetadata.progress(id)?.get("receivedByteLength"))
    assertEquals(false, DatTransferMetadata.progress(id)?.get("complete"))
    assertEquals("compressed-fixture", annotated.body?.string())
    assertEquals(18L, DatTransferMetadata.progress(id)?.get("receivedByteLength"))
    assertEquals(true, DatTransferMetadata.progress(id)?.get("complete"))
    assertEquals(null, DatTransferMetadata.progress("expired"))
  }

  @Test
  fun boundsCompletedTransferMetadata() {
    val first = DatTransferMetadata.annotateResponse(response("/board/dat/first.dat"), "current")
    val firstId = first.header(DatTransferMetadata.ID_HEADER)!!
    repeat(64) { DatTransferMetadata.annotateResponse(response("/board/dat/$it.dat"), "current").close() }
    assertEquals(null, DatTransferMetadata.progress(firstId))
    first.close()
  }

  @Test
  fun usesBodyFramingRatherThanAnInapplicableContentLength() {
    val original = response("/board/dat/123.dat").newBuilder()
      .header("Content-Length", "1")
      .body(Buffer().writeUtf8("compressed-fixture").asResponseBody(null, -1))
      .build()
    val annotated = DatTransferMetadata.annotateResponse(original, "current")
    val id = annotated.header(DatTransferMetadata.ID_HEADER)!!
    annotated.body!!.source().request(1)
    assertEquals(false, DatTransferMetadata.progress(id)?.get("complete"))
    assertEquals("compressed-fixture", annotated.body!!.string())
    assertEquals(true, DatTransferMetadata.progress(id)?.get("complete"))
  }

  @Test
  fun keepsCachedCodingAndDoesNotReuseOldTransferProgressAfter304() {
    val cached = response("/board/dat/123.dat").newBuilder().body(null).build()
    val notModified = cached.newBuilder().code(304).body(null).build()
    val decoded = cached.newBuilder().removeHeader("Content-Encoding").removeHeader("Content-Length")
      .cacheResponse(cached).networkResponse(notModified).body("decoded".toResponseBody()).build()
    val annotated = DatTransferMetadata.annotateCachedResponse(decoded, "current")
    assertEquals("gzip", annotated.header(DatTransferMetadata.ENCODING_HEADER))
    assertEquals("0", annotated.header(DatTransferMetadata.LENGTH_HEADER))
    assertEquals("1", annotated.header(DatTransferMetadata.CACHE_HEADER))
    assertEquals(null, annotated.header(DatTransferMetadata.ID_HEADER))
    assertSame(decoded.body, annotated.body)
  }

  @Test
  fun doesNotTreatANewNetwork200AsCachedBody() {
    val previous = response("/board/dat/123.dat").newBuilder().body(null).build()
    val fresh = response("/board/dat/123.dat").newBuilder().body(null).build()
    val current = response("/board/dat/123.dat").newBuilder().cacheResponse(previous).networkResponse(fresh).build()
    assertSame(current, DatTransferMetadata.annotateCachedResponse(current, "current"))
  }

  @Test
  fun identifiesChunkedIdentityAndDropsInvalidOriginLengths() {
    for (length in listOf(null, "-1", "invalid")) {
      val builder = response("/board/dat/123.dat").newBuilder().removeHeader("Content-Encoding")
      if (length == null) builder.removeHeader("Content-Length") else builder.header("Content-Length", length)
      val annotated = DatTransferMetadata.annotateResponse(builder.build(), "current")
      assertEquals("identity", annotated.header(DatTransferMetadata.ENCODING_HEADER))
      assertEquals(null, annotated.header(DatTransferMetadata.LENGTH_HEADER))
    }
  }

  @Test
  fun leavesOtherResourcesAndHeadRequestsUnchanged() {
    for (original in listOf(response("/subject.txt"), response("/test/read.cgi/board/123/"), response("/board/dat/123.dat", "HEAD"))) {
      assertSame(original, DatTransferMetadata.annotateResponse(original, "current"))
    }
  }
}
