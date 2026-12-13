package expo.modules.legacytextdecoder

import java.nio.ByteBuffer
import java.nio.charset.Charset
import java.nio.charset.CharacterCodingException
import java.nio.charset.CodingErrorAction
import java.nio.charset.StandardCharsets

private const val INVALID_CP932_PLACEHOLDER_BYTE = 0xfc.toByte()

/** UTF-8として妥当ならそのまま返し、不正なバイト列ならnullを返す。 */
internal fun decodeUtf8OrNull(bytes: ByteArray, firstChunk: Boolean = true): String? = try {
  val decoded = StandardCharsets.UTF_8
    .newDecoder()
    .onMalformedInput(CodingErrorAction.REPORT)
    .onUnmappableCharacter(CodingErrorAction.REPORT)
    .decode(ByteBuffer.wrap(bytes))
    .toString()
  if (firstChunk) decoded.removePrefix("\uFEFF") else decoded
} catch (_: CharacterCodingException) {
  null
}

/** 一部掲示板がCP932本文へ出力する未割り当てのFC FCだけを除去する。 */
private fun stripInvalidCp932PlaceholderPairs(bytes: ByteArray): ByteArray {
  var pairFound = false
  for (index in 0 until bytes.size - 1) {
    if (bytes[index] == INVALID_CP932_PLACEHOLDER_BYTE && bytes[index + 1] == INVALID_CP932_PLACEHOLDER_BYTE) {
      pairFound = true
      break
    }
  }
  if (!pairFound) return bytes

  val sanitized = ByteArray(bytes.size)
  var readIndex = 0
  var writeIndex = 0
  while (readIndex < bytes.size) {
    if (
      readIndex + 1 < bytes.size &&
        bytes[readIndex] == INVALID_CP932_PLACEHOLDER_BYTE &&
        bytes[readIndex + 1] == INVALID_CP932_PLACEHOLDER_BYTE
    ) {
      readIndex += 2
      continue
    }
    val lead = bytes[readIndex].toInt() and 0xff
    sanitized[writeIndex++] = bytes[readIndex++]
    if ((lead in 0x81..0x9f || lead in 0xe0..0xfc) && readIndex < bytes.size) {
      val trail = bytes[readIndex].toInt() and 0xff
      // 末尾FCと次の先頭FCが隣り合っても、文字の境界をまたいで除去しない。
      if (trail in 0x40..0xfc && trail != 0x7f) sanitized[writeIndex++] = bytes[readIndex++]
    }
  }
  return sanitized.copyOf(writeIndex)
}

/** UTF-8ではないと確定した本文を、既存の置換規則で変換する。 */
internal fun decodeLegacyBytes(bytes: ByteArray, legacyEncoding: String): String = when (legacyEncoding) {
  "EUC-JP" -> String(bytes, Charset.forName("EUC-JP"))
  else -> String(stripInvalidCp932PlaceholderPairs(bytes), Charset.forName("Windows-31J"))
}

internal data class DecodedDatChunk(val text: String, val utf8: Boolean)

/** Shift_JIS DATの完全行を差分変換し、以降の変換で引き継ぐUTF-8判定も返す。 */
internal fun decodeDatTextChunk(
  bytes: ByteArray,
  legacyEncoding: String,
  forceLegacy: Boolean,
  firstChunk: Boolean
): DecodedDatChunk {
  val utf8 = if (forceLegacy) null else decodeUtf8OrNull(bytes, firstChunk)
  return if (utf8 != null) DecodedDatChunk(utf8, true)
    else DecodedDatChunk(decodeLegacyBytes(bytes, legacyEncoding), false)
}
