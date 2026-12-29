package expo.modules.legacytextdecoder

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.functions.Coroutine
import kotlinx.coroutines.yield
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicBoolean

private val datParseCancellationByRequestId = ConcurrentHashMap<String, AtomicBoolean>()

/** Android標準Charsetで大きな掲示板本文をJSスレッド上のiconv走査なしに復元する。 */
class LegacyTextDecoderModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("LegacyTextDecoder")

    Constant("datTransferMetadataToken") { DatTransferMetadata.token }
    Function("getDatTransferProgress") { id: String -> DatTransferMetadata.progress(id) }

    Function("appendThreadLayoutKeysHash") { keys: List<String>, startingIndex: Int, first: Int, second: Int ->
      appendThreadLayoutKeysHash(keys, startingIndex, first, second)
    }

    // Activity停止中もnative queueからPromiseを返し、背景解析をJSタイマー待ちにしない。
    AsyncFunction("yieldDatControl") Coroutine { -> yield() }

    Function("decode") { bytes: ByteArray, legacyEncoding: String ->
      decodeUtf8OrNull(bytes) ?: decodeLegacyBytes(bytes, legacyEncoding)
    }

    // 診断ビルドだけが呼び、文字列変換とブリッジ転送の時間を分離する。
    Function("decodeWithMetrics") { bytes: ByteArray, legacyEncoding: String ->
      val startedAt = System.nanoTime()
      val utf8 = decodeUtf8OrNull(bytes)
      val utf8DecodedAt = System.nanoTime()
      val text = utf8 ?: decodeLegacyBytes(bytes, legacyEncoding)
      val decodedAt = System.nanoTime()
      mapOf(
        "text" to text,
        "utf8" to (utf8 != null),
        "nativeDecodeDurationMs" to (decodedAt - startedAt) / 1_000_000.0,
        "nativeUtf8DurationMs" to (utf8DecodedAt - startedAt) / 1_000_000.0,
        "nativeLegacyDurationMs" to (decodedAt - utf8DecodedAt) / 1_000_000.0
      )
    }

    Function("decodeDatChunk") { bytes: ByteArray, legacyEncoding: String, forceLegacy: Boolean, firstChunk: Boolean ->
      val decoded = decodeDatTextChunk(bytes, legacyEncoding, forceLegacy, firstChunk)
      mapOf("text" to decoded.text, "utf8" to decoded.utf8)
    }

    Function("beginDatParse") { requestId: String ->
      datParseCancellationByRequestId[requestId] = AtomicBoolean(false)
    }

    Function("cancelDatParse") { requestId: String ->
      datParseCancellationByRequestId[requestId]?.set(true)
    }

    Function("finishDatParse") { requestId: String ->
      datParseCancellationByRequestId.remove(requestId)
    }

    AsyncFunction("parseDat") { datText: String, startingIndex: Int, requestId: String ->
      parseRequestedDat(datText, startingIndex, requestId, useBodySources = false)
    }

    AsyncFunction("parseDatWithBodySources") { datText: String, startingIndex: Int, requestId: String ->
      parseRequestedDat(datText, startingIndex, requestId, useBodySources = true)
    }
  }

  /** 旧JSの文字列形式と、本文の原文参照に対応した形式で同じ中断処理を使う。 */
  private fun parseRequestedDat(datText: String, startingIndex: Int, requestId: String, useBodySources: Boolean): String {
    val cancellation = datParseCancellationByRequestId.computeIfAbsent(requestId) { AtomicBoolean(false) }
    try {
      return parseDatNativeJson(datText, startingIndex, useBodySources) {
        cancellation.get() || Thread.currentThread().isInterrupted
      }
    } finally {
      datParseCancellationByRequestId.remove(requestId, cancellation)
    }
  }
}
