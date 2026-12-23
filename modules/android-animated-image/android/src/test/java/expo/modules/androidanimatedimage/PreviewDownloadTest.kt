package expo.modules.androidanimatedimage

import java.io.IOException
import java.net.ServerSocket
import kotlin.concurrent.thread
import okhttp3.OkHttpClient
import okhttp3.Request
import org.junit.Assert.*
import org.junit.Test

/** 実際のソケットでヘッダー待ちと本文待ちを分離し、先頭受信後の期限解除も確かめる。 */
class PreviewDownloadTest {
  private val client = OkHttpClient()

  private fun request(policy: PreviewDownload, headers: String, send: (java.io.OutputStream) -> Unit): String {
    ServerSocket(0, 1, java.net.InetAddress.getByName("127.0.0.1")).use { server ->
      thread(isDaemon = true) {
        try {
          server.accept().use { socket ->
            val input = socket.getInputStream().bufferedReader()
            while (!input.readLine().isNullOrEmpty()) {}
            val out = socket.getOutputStream()
            out.write("HTTP/1.1 $headers\r\nConnection: close\r\n\r\n".toByteArray())
            send(out)
          }
        } catch (_: IOException) {
          // 期限超過・サイズ拒否でクライアントが先に閉じる場合がある。
        }
      }
      val request = Request.Builder().url("http://127.0.0.1:${server.localPort}/preview").build()
      return policy.open(client.newCall(request)).use { it.body!!.string() }
    }
  }

  @Test fun firstByteDeadlineIncludesResponseHeaders() {
    val started = System.nanoTime()
    assertThrows(IOException::class.java) {
      request(PreviewDownload(0, true, 400), "200 OK\r\nContent-Length: 1") {
        Thread.sleep(2000)
        it.write(97)
      }
    }
    assertTrue((System.nanoTime() - started) / 1_000_000 < 1800)
  }

  @Test fun progressMayOutliveTheFirstByteDeadline() {
    assertEquals("ab", request(PreviewDownload(2, false, 400), "200 OK\r\nContent-Length: 2") {
      it.write(97)
      Thread.sleep(650)
      it.write(98)
    })
  }

  @Test fun rejectsErrorsAndBlockedSizesBeforeReading() {
    for ((headers, reason) in listOf("404 Not Found" to "404", "410 Gone" to "410",
      "200 OK" to "サイズ不明", "200 OK\r\nContent-Length: 3" to "上限")) {
      val error = assertThrows(IOException::class.java) {
        request(PreviewDownload(2, false), headers) {}
      }
      assertTrue(error.message!!.contains(reason))
    }
    assertEquals("a", request(PreviewDownload(2, true), "200 OK") { it.write(97) })
  }
}
