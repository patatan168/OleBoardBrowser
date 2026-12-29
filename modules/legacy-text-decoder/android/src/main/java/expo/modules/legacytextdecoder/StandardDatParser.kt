package expo.modules.legacytextdecoder

import java.util.concurrent.Callable
import java.util.concurrent.ExecutionException
import java.util.concurrent.Executors

private const val DAT_SEPARATOR = "<>"
private const val SIMPLE_WACCHOI_OPEN = "</b>("
private const val SIMPLE_WACCHOI_CLOSE = ")<b>"
private const val HALF_WIDTH_GLYPH_UNITS = 55
private const val FULL_WIDTH_GLYPH_UNITS = 100
private const val FIRST_HASH_SEED = -559_038_737
private const val SECOND_HASH_SEED = 0x41c6ce57
private const val FIRST_HASH_MULTIPLIER = -1_640_531_535
private const val SECOND_HASH_MULTIPLIER = 1_597_334_677
private const val FINALIZE_FIRST_MULTIPLIER = -2_048_144_789
private const val FINALIZE_SECOND_MULTIPLIER = -1_028_477_387
private const val PARALLEL_PARSE_THRESHOLD = 512
private const val PARALLEL_LONG_DAT_MIN_RESPONSES = 64
private const val PARALLEL_LONG_DAT_MIN_CHARACTERS = 32_768
private const val PARALLEL_CHUNK_COUNT = 4
private const val INITIAL_LAYOUT_HINT_SCHEMA_VERSION = 1

private val datParserExecutor = Executors.newFixedThreadPool(PARALLEL_CHUNK_COUNT - 1) { runnable ->
  Thread(runnable, "dat-parser-worker").apply { isDaemon = true }
}

private val tagPattern = Regex("</?[A-Za-z][A-Za-z0-9:-]*(?:\\s[^<>]*)?\\s*/?>", RegexOption.IGNORE_CASE)
private val datBreakPattern = Regex(" <br\\s*/?> |<br\\s*/?>", RegexOption.IGNORE_CASE)
private val datHorizontalRulePattern = Regex("\\s*<hr\\s*/?>\\s*", RegexOption.IGNORE_CASE)
private val datAnchorPattern = Regex("<a[^>]*>(.*?)</a>", RegexOption.IGNORE_CASE)
private val carriageReturnPattern = Regex("\\r\\n?")
private val taggedIdentityPattern = Regex("\\s*</b>\\s*\\(([^()]*)\\)<b>", RegexOption.IGNORE_CASE)
private val trailingIdentityPattern = Regex("\\s*</b>\\s*\\(([^()]*)\\)<b>\\s*$", RegexOption.IGNORE_CASE)
private val trailingRegionPattern = Regex(
  "\\s*<small\\b[^>]*>\\s*\\[[^\\]\\r\\n<>]+\\]\\s*</small>\\s*$",
  RegexOption.IGNORE_CASE
)
private val taggedNameValue = Regex("""</b>\s*([^<>]*?)\s*<b>""", RegexOption.IGNORE_CASE)
private val puniStatusValue = Regex(
  """【残高[:：][^【】\r\n]+】|【ぷにん法帖Lv\.[0-9]+[^【】\r\n]*】|【経験値[:：][0-9]+/[0-9]+】|【(?:レベル|総カキコ数)[:：]\s*[0-9]+】|[🥚🐣🐤🐥🐔☭]"""
)
private val serverGeneratedNameSuffixPattern = Regex("(?:@|＠)転載禁止\\s*$")
private val secondaryIdPattern = Regex("^[0-9a-f]{7}$", RegexOption.IGNORE_CASE)
private val donguriRolePattern = Regex(
  "(?:</b>\\s*)?(?:<span\\b[^>]*>\\s*)?((?:警備員|ハンター)(?:\\[[^\\]\\r\\n<>]*\\])+)(?:\\s*</span>)?(?:\\s*<b>)?",
  RegexOption.IGNORE_CASE
)
private val donguriOutagePattern = Regex(
  "</b>\\s*(?:<span\\b[^>]*>\\s*)?(ころころ)(?:\\s*</span>)?\\s*<b>",
  RegexOption.IGNORE_CASE
)

private data class StandardDatFields(
  val name: String,
  val mail: String,
  val date: String,
  val body: String
)

private data class ParsedName(
  val name: String,
  val wacchoi: String,
  val secondaryId: String,
  val donguri: String,
  val nameIndexName: String?
)

private data class ParsedDatFields(
  val index: Int?,
  val name: String,
  val mail: String,
  val date: String,
  val body: String,
  val separateId: String?
)

private data class Fingerprint(
  val hash: String,
  val bodyHasUrlScheme: Boolean,
  val bodyLayoutHint: Any,
  val bodyUrlRanges: List<Int>
)

private data class DatLineRanges(
  val starts: IntArray,
  val ends: IntArray,
  val count: Int
)

private enum class DatBodyFormatMode {
  LEGACY_COMMON,
  DECODE_FIRST_COMMON,
  REGEX
}

internal class DatParseCancelledException : RuntimeException("DAT parsing was cancelled")

/** 呼び出し元またはworker割込みによる解析中断を、次の割り当て前に通知する。 */
private fun ensureDatParseActive(shouldCancel: () -> Boolean) {
  if (shouldCancel()) throw DatParseCancelledException()
}

internal data class NativeDatPost(
  val index: Int,
  val name: String,
  val mail: String,
  val date: String,
  val id: String,
  val secondaryId: String,
  val body: String,
  val bodyHasUrlScheme: Boolean,
  val bodyLayoutHint: Any,
  val hash: String,
  val wacchoi: String,
  val donguri: String,
  val headerLayoutHint: List<Int>,
  val bodyUrlRanges: List<Int>,
  val nameIndexName: String? = null,
  val bodySource: DatBodySource? = null
)

/** 整形済み本文のうち元DATから転記できる区間。位置はKotlinとJSで共通のUTF-16単位。 */
internal data class DatBodySource(val start: Int, val end: Int, val prefix: String, val suffix: String)

/** 先頭行の長い文字列が原文に残っている場合だけ参照にする。安価の記号と改行以降は整形結果を保持する。 */
private fun findBodySource(line: String, lineStart: Int, body: String): DatBodySource? {
  if (body.length < 64 || line.length > 8192) return null
  var start = 0
  while (start < body.length && body[start] == '>') start++
  val newline = body.indexOf('\n', start)
  val end = if (newline < 0) body.length else newline
  if (end - start < 64) return null
  val offset = line.indexOf(body.substring(start, end))
  if (offset < 0) return null
  val absolute = lineStart + offset
  return DatBodySource(absolute, absolute + end - start, body.substring(0, start), body.substring(end))
}

/** 通常DAT・したらばraw・まちBBS offlawを表示用レスへ一括変換する。 */
internal fun parseDatNative(
  datText: String,
  startingIndex: Int,
  useBodySources: Boolean = false,
  shouldCancel: () -> Boolean = { false }
): List<NativeDatPost> {
  ensureDatParseActive(shouldCancel)
  val ranges = collectDatLineRanges(datText, shouldCancel)
  // 初回先行表示の長文DATは、レス数が少なくても本文量に応じて並列化する。
  val hasLongBodies = ranges.count >= PARALLEL_LONG_DAT_MIN_RESPONSES &&
    datText.length >= PARALLEL_LONG_DAT_MIN_CHARACTERS
  if (ranges.count < PARALLEL_PARSE_THRESHOLD && !hasLongBodies) {
    return parseDatLineRange(datText, ranges, 0, ranges.count, startingIndex, useBodySources, shouldCancel)
  }
  val chunkSize = (ranges.count + PARALLEL_CHUNK_COUNT - 1) / PARALLEL_CHUNK_COUNT
  val futures = (1 until PARALLEL_CHUNK_COUNT).mapNotNull { chunkIndex ->
    val from = chunkIndex * chunkSize
    if (from >= ranges.count) return@mapNotNull null
    val to = minOf(from + chunkSize, ranges.count)
    datParserExecutor.submit(Callable { parseDatLineRange(datText, ranges, from, to, startingIndex, useBodySources, shouldCancel) })
  }
  try {
    val posts = ArrayList<NativeDatPost>(ranges.count)
    posts.addAll(parseDatLineRange(datText, ranges, 0, minOf(chunkSize, ranges.count), startingIndex, useBodySources, shouldCancel))
    futures.forEach { future ->
      ensureDatParseActive(shouldCancel)
      try {
        posts.addAll(future.get())
      } catch (error: ExecutionException) {
        throw error.cause ?: error
      }
    }
    ensureDatParseActive(shouldCancel)
    return posts
  } catch (reason: Throwable) {
    futures.forEach { it.cancel(true) }
    throw reason
  }
}

/** 指定した行区間を解析し、通常DATの暗黙レス番号には全体内の行順を使う。 */
private fun parseDatLineRange(
  datText: String,
  ranges: DatLineRanges,
  from: Int,
  to: Int,
  startingIndex: Int,
  useBodySources: Boolean,
  shouldCancel: () -> Boolean
): List<NativeDatPost> {
  val posts = ArrayList<NativeDatPost>(to - from)
  var lastNameField: String? = null
  var lastName: ParsedName? = null
  for (lineIndex in from until to) {
    ensureDatParseActive(shouldCancel)
    val line = datText.substring(ranges.starts[lineIndex], ranges.ends[lineIndex])
    val firstSeparator = line.indexOf(DAT_SEPARATOR)
    val fields = splitDatLine(line, firstSeparator)
    val parsedName = if (lastName != null && lastNameField == fields.name) lastName else parseName(fields.name)
    lastNameField = fields.name
    lastName = parsedName
    val date = extractDate(fields.date)
    val id = fields.separateId ?: extractId(fields.date)
    val body = formatDatBody(fields.body)
    val hashName = if (parsedName.donguri.isEmpty()) parsedName.name else "${parsedName.name} ${parsedName.donguri}".trim()
    val fingerprint = createFingerprint(
      hashName + fields.mail + id + parsedName.secondaryId + parsedName.wacchoi + removeDateMilliseconds(date),
      body
    )

    val responseIndex = fields.index ?: startingIndex + lineIndex + 1
    posts += NativeDatPost(
      index = responseIndex,
      name = parsedName.name,
      mail = fields.mail,
      date = date,
      id = id,
      secondaryId = parsedName.secondaryId,
      body = body,
      bodyHasUrlScheme = fingerprint.bodyHasUrlScheme,
      bodyLayoutHint = fingerprint.bodyLayoutHint,
      hash = fingerprint.hash,
      wacchoi = parsedName.wacchoi,
      donguri = parsedName.donguri,
      headerLayoutHint = createHeaderLayoutHint(
        responseIndex,
        parsedName.name,
        parsedName.donguri,
        parsedName.wacchoi,
        parsedName.secondaryId,
        date,
        id
      ),
      bodyUrlRanges = fingerprint.bodyUrlRanges,
      nameIndexName = parsedName.nameIndexName,
      bodySource = if (useBodySources) findBodySource(line, ranges.starts[lineIndex], body) else null
    )
  }
  return posts
}

/** 有効なDAT行の開始・終了位置だけを整数配列へ集め、並列処理時の文字列複製を避ける。 */
private fun collectDatLineRanges(datText: String, shouldCancel: () -> Boolean): DatLineRanges {
  val capacity = estimateLineCount(datText)
  val starts = IntArray(capacity)
  val ends = IntArray(capacity)
  var count = 0
  var lineStart = 0
  while (lineStart < datText.length) {
    if (count % 128 == 0) ensureDatParseActive(shouldCancel)
    val newlineIndex = datText.indexOf('\n', lineStart)
    val lineEnd = if (newlineIndex < 0) datText.length else newlineIndex
    if (lineEnd > lineStart && !(lineEnd == lineStart + 1 && datText[lineStart] == '\r')) {
      if (!isBlankRange(datText, lineStart, lineEnd)) {
        starts[count] = lineStart
        ends[count] = lineEnd
        count += 1
      }
    }
    lineStart = if (newlineIndex < 0) datText.length else newlineIndex + 1
  }
  return DatLineRanges(starts, ends, count)
}

/** 部分文字列を作らずに空白だけの行か判定する。 */
private fun isBlankRange(value: String, start: Int, end: Int): Boolean {
  for (offset in start until end) if (!value[offset].isWhitespace()) return false
  return true
}

/** 解析結果を1本のJSON文字列へ詰め、Expoブリッジの大量フィールド変換を避ける。 */
internal fun parseDatNativeJson(
  datText: String,
  startingIndex: Int,
  useBodySources: Boolean = false,
  shouldCancel: () -> Boolean = { false }
): String {
  val startedAt = System.nanoTime()
  val posts = parseDatNative(datText, startingIndex, useBodySources, shouldCancel)
  val parsedAt = System.nanoTime()
  val referencedLength = if (useBodySources) posts.sumOf { post ->
    post.bodySource?.let { it.end - it.start } ?: 0
  } else 0
  val json = StringBuilder(datText.length - referencedLength + posts.size * 112)
  json.append("{\"posts\":[")
  posts.forEachIndexed { index, post ->
    ensureDatParseActive(shouldCancel)
    if (index > 0) json.append(',')
    appendPostJson(json, post)
  }
  val finishedAt = System.nanoTime()
  val durationMs = (finishedAt - startedAt) / 1_000_000.0
  val parseDurationMs = (parsedAt - startedAt) / 1_000_000.0
  val jsonDurationMs = (finishedAt - parsedAt) / 1_000_000.0
  ensureDatParseActive(shouldCancel)
  return json
    .append("],\"initialLayoutHintSchemaVersion\":").append(INITIAL_LAYOUT_HINT_SCHEMA_VERSION)
    .append(",\"nativeDurationMs\":").append(durationMs)
    .append(",\"nativeParseDurationMs\":").append(parseDurationMs)
    .append(",\"nativeJsonDurationMs\":").append(jsonDurationMs)
    .append('}')
    .toString()
}

/** 固定順配列として1レスを直列化し、キー文字列と中間JSONObjectを割り当てない。 */
private fun appendPostJson(json: StringBuilder, post: NativeDatPost) {
  json.append('[').append(post.index).append(',')
  appendJsonString(json, post.name)
  json.append(',')
  appendJsonString(json, post.mail)
  json.append(',')
  appendJsonString(json, post.date)
  json.append(',')
  appendJsonString(json, post.id)
  json.append(',')
  appendJsonString(json, post.secondaryId)
  json.append(',')
  val source = post.bodySource
  if (source == null) {
    appendJsonString(json, post.body)
  } else {
    json.append('[').append(source.start).append(',').append(source.end)
    if (source.prefix.isNotEmpty() || source.suffix.isNotEmpty()) {
      json.append(',')
      appendJsonString(json, source.prefix)
      json.append(',')
      appendJsonString(json, source.suffix)
    }
    json.append(']')
  }
  json.append(',').append(post.bodyHasUrlScheme).append(',')
  appendLayoutHintJson(json, post.bodyLayoutHint)
  json.append(',')
  appendJsonString(json, post.hash)
  json.append(',')
  appendJsonString(json, post.wacchoi)
  json.append(',')
  appendJsonString(json, post.donguri)
  json.append(',')
  appendIntegerListJson(json, post.headerLayoutHint)
  json.append(',')
  appendIntegerListJson(json, post.bodyUrlRanges)
  json.append(',')
  if (post.nameIndexName == null) json.append("null") else appendJsonString(json, post.nameIndexName)
  json.append(']')
}

/** 本文幅ヒントを単一数値または数値配列として直列化する。 */
private fun appendLayoutHintJson(json: StringBuilder, value: Any) {
  if (value !is List<*>) {
    json.append(value)
    return
  }
  appendIntegerListJson(json, value)
}

/** 整数リストを中間JSONオブジェクトなしで直列化する。 */
private fun appendIntegerListJson(json: StringBuilder, value: List<*>) {
  json.append('[')
  value.forEachIndexed { index, width ->
    if (index > 0) json.append(',')
    json.append(width)
  }
  json.append(']')
}

/** エスケープ不要の連続区間をまとめて転記し、長文の1文字ごとの追加を避ける。 */
private fun appendJsonString(json: StringBuilder, value: String) {
  if (value.isEmpty()) {
    json.append("\"\"")
    return
  }
  json.append('"')
  var plainStart = 0
  for (index in value.indices) {
    val character = value[index]
    if (character != '"' && character != '\\' && character.code >= 0x20) continue
    json.append(value, plainStart, index)
    when (character) {
      '"' -> json.append("\\\"")
      '\\' -> json.append("\\\\")
      '\b' -> json.append("\\b")
      '\u000c' -> json.append("\\f")
      '\n' -> json.append("\\n")
      '\r' -> json.append("\\r")
      '\t' -> json.append("\\t")
      else -> if (character.code < 0x20) {
        json.append("\\u").append(character.code.toString(16).padStart(4, '0'))
      }
    }
    plainStart = index + 1
  }
  json.append(value, plainStart, value.length)
  json.append('"')
}

/** 改行数を上限に初期容量を確保し、配列拡張を抑える。 */
private fun estimateLineCount(value: String): Int {
  var count = 1
  var offset = value.indexOf('\n')
  while (offset >= 0) {
    count += 1
    offset = value.indexOf('\n', offset + 1)
  }
  return count
}

/** 3種類のDAT列を判別し、番号付き形式では先頭レス番号と別フィールドIDも保持する。 */
private fun splitDatLine(line: String, firstSeparator: Int): ParsedDatFields {
  if (firstSeparator >= 0 && isAsciiNumber(line, firstSeparator)) {
    val numbered = splitNumberedDatLineOrNull(line)
    if (numbered != null) return numbered
  }
  val fields = splitStandardDatLine(line, firstSeparator)
  return ParsedDatFields(null, fields.name, fields.mail, fields.date, fields.body, null)
}

/** 先頭欄がASCII数字だけで構成されるか判定する。 */
private fun isAsciiNumber(line: String, end: Int): Boolean {
  if (end <= 0) return false
  for (index in 0 until end) if (line[index] !in '0'..'9') return false
  return true
}

/** したらばrawまたはまちBBS offlawの列なら固有配置で取り出す。 */
private fun splitNumberedDatLineOrNull(line: String): ParsedDatFields? {
  val parts = line.split(DAT_SEPARATOR)
  val index = parts.firstOrNull()?.toIntOrNull() ?: return null
  if (parts.size >= 7) {
    return ParsedDatFields(index, parts[1], parts[2], parts[3], parts[4], parts[6])
  }
  val date = parts.getOrNull(3) ?: return null
  if (parts.size < 5 || !hasDatePrefix(date)) return null
  return ParsedDatFields(index, parts[1], parts[2], date, parts[4], null)
}

/** まちBBS形式を通常DATの数字名から区別する日付接頭辞を判定する。 */
private fun hasDatePrefix(value: String): Boolean =
  value.length >= 10 &&
    value[0].isDigit() && value[1].isDigit() && value[2].isDigit() && value[3].isDigit() &&
    value[4] == '/' && value[5].isDigit() && value[6].isDigit() &&
    value[7] == '/' && value[8].isDigit() && value[9].isDigit()

/** 通常DATの先頭4列だけを抽出する。 */
private fun splitStandardDatLine(line: String, firstSeparator: Int): StandardDatFields {
  if (firstSeparator < 0) return StandardDatFields(line, "", "", "")
  val mailStart = firstSeparator + DAT_SEPARATOR.length
  val secondSeparator = line.indexOf(DAT_SEPARATOR, mailStart)
  val dateStart = secondSeparator + DAT_SEPARATOR.length
  val thirdSeparator = if (secondSeparator < 0) -1 else line.indexOf(DAT_SEPARATOR, dateStart)
  if (secondSeparator < 0 || thirdSeparator < 0) {
    val parts = line.split(DAT_SEPARATOR)
    return StandardDatFields(
      parts.getOrElse(0) { "" },
      parts.getOrElse(1) { "" },
      parts.getOrElse(2) { "" },
      parts.getOrElse(3) { "" }
    )
  }
  val bodyStart = thirdSeparator + DAT_SEPARATOR.length
  val fourthSeparator = line.indexOf(DAT_SEPARATOR, bodyStart)
  return StandardDatFields(
    line.substring(0, firstSeparator),
    line.substring(mailStart, secondSeparator),
    line.substring(dateStart, thirdSeparator),
    line.substring(bodyStart, if (fourthSeparator < 0) line.length else fourthSeparator)
  )
}

/** 名前の太字の外にあるぷにぷに板のレベル・絵文字だけを索引から除く。 */
private fun stripTaggedPuniStatus(field: String): String {
  if (!field.contains('<')) return field
  return taggedNameValue.replace(field) { match ->
    val value = match.groupValues[1]
    val decoded = if (value.startsWith("&#")) decodeHtmlEntities(value) else value
    if (puniStatusValue.matches(decoded)) "" else match.value
  }.trimEnd()
}

/** 名前欄から表示名、ワッチョイ、追加ID、どんぐり表記を分離する。 */
private fun parseName(nameField: String): ParsedName {
  if (!nameField.contains('<') && !nameField.contains("警備員[") && !nameField.contains("ハンター[")) {
    return ParsedName(decodeHtmlEntities(nameField.trim()), "", "", "", null)
  }
  val simple = parseSimpleWacchoiOrNull(nameField)
  if (simple != null) return simple

  val groups = taggedIdentityPattern.findAll(nameField).toList()
  val structuredIndex = groups.indexOfLast { it.groupValues[1].contains('-') }
  val wacchoiMatch = groups.getOrNull(structuredIndex) ?: trailingIdentityPattern.find(nameField)
  val followingGroup = if (structuredIndex >= 0) groups.getOrNull(structuredIndex + 1) else null
  val secondaryIdMatch = followingGroup?.takeIf { secondaryIdPattern.matches(it.groupValues[1]) }
  val removedOffsets = setOfNotNull(wacchoiMatch?.range?.first, secondaryIdMatch?.range?.first)
  val identityFreeName = taggedIdentityPattern.replace(nameField) { match ->
    if (match.range.first in removedOffsets) "" else match.value
  }
  val donguriMatch = donguriRolePattern.find(nameField) ?: donguriOutagePattern.find(nameField)
  val donguriFreeName = donguriMatch?.value?.let { identityFreeName.replaceFirst(it, "") } ?: identityFreeName
  val tagFreeName = if (donguriFreeName.contains('<')) tagPattern.replace(donguriFreeName, "") else donguriFreeName
  val serverGeneratedNameFreeField = serverGeneratedNameSuffixPattern.replace(
    stripTaggedPuniStatus(trailingRegionPattern.replace(taggedIdentityPattern.replace(nameField, ""), "")),
    ""
  )
  val donguriFreeNameIndex =
    donguriMatch?.value?.let { serverGeneratedNameFreeField.replaceFirst(it, "") } ?: serverGeneratedNameFreeField
  val tagFreeNameIndex =
    if (donguriFreeNameIndex.contains('<')) tagPattern.replace(donguriFreeNameIndex, "") else donguriFreeNameIndex
  val name = decodeHtmlEntities(tagFreeName.trim())
  val nameIndexName = decodeHtmlEntities(tagFreeNameIndex.trim())

  return ParsedName(
    name,
    wacchoiMatch?.groupValues?.get(1)?.trim().orEmpty(),
    secondaryIdMatch?.groupValues?.get(1)?.trim().orEmpty(),
    donguriMatch?.groupValues?.get(1)?.trim().orEmpty(),
    nameIndexName.takeIf { it != name }
  )
}

/** 頻出する単一ワッチョイ形式を正規表現や一時配列なしで分離する。 */
private fun parseSimpleWacchoiOrNull(nameField: String): ParsedName? {
  if (!nameField.endsWith(SIMPLE_WACCHOI_CLOSE)) return null
  val openIndex = nameField.indexOf(SIMPLE_WACCHOI_OPEN)
  if (openIndex < 0 || nameField.indexOf(SIMPLE_WACCHOI_OPEN, openIndex + SIMPLE_WACCHOI_OPEN.length) >= 0) {
    return null
  }
  if (nameField.contains("警備員[") || nameField.contains("ハンター[") || nameField.contains("ころころ")) {
    return null
  }
  val valueStart = openIndex + SIMPLE_WACCHOI_OPEN.length
  val valueEnd = nameField.length - SIMPLE_WACCHOI_CLOSE.length
  val wacchoi = nameField.substring(valueStart, valueEnd).trim()
  if (!wacchoi.contains('-') || wacchoi.contains('(') || wacchoi.contains(')')) return null
  val rawName = nameField.substring(0, openIndex).trimEnd()
  val tagFreeName = if (rawName.contains('<')) tagPattern.replace(rawName, "") else rawName
  val name = decodeHtmlEntities(tagFreeName.trim())
  val nameIndex = if (rawName.contains('<')) {
    decodeHtmlEntities(tagPattern.replace(stripTaggedPuniStatus(rawName), "").trim()).takeIf { it != name }
  } else null
  return ParsedName(name, wacchoi, "", "", nameIndex)
}

/** 日付欄から表示日付だけを取り出す。 */
private fun extractDate(dateField: String): String {
  val idSeparator = dateField.indexOf(" ID:")
  return if (idSeparator < 0) dateField else dateField.substring(0, idSeparator)
}

/** 日付欄から投稿者IDを取り出す。 */
private fun extractId(dateField: String): String {
  val markerIndex = dateField.indexOf("ID:")
  if (markerIndex < 0) return ""
  val valueStart = markerIndex + 3
  var valueEnd = valueStart
  while (valueEnd < dateField.length && dateField[valueEnd].code > 0x20) valueEnd += 1
  return dateField.substring(valueStart, valueEnd)
}

/** DAT本文の外側空白、改行タグ、文字参照を表示文字列へ戻す。 */
private fun formatDatBody(rawBody: String): String {
  if (rawBody.isEmpty()) return ""
  val start = if (rawBody.first() == ' ') 1 else 0
  val end = if (rawBody.last() == ' ' && rawBody.length > start) rawBody.length - 1 else rawBody.length
  var body = rawBody.substring(start, end)
  if (!body.contains('<')) {
    // タグのない本文は、従来どおり生のCRを先に正規化し、その後で文字参照を復元する。
    if (body.contains('\r')) body = carriageReturnPattern.replace(body, "\n")
    return decodeHtmlEntities(body)
  }
  val formatMode = classifyDatBodyFormatting(body)
  if (formatMode != DatBodyFormatMode.REGEX) {
    // <br>を<b>と誤認していた本文は、従来の正規表現経路と同じく文字参照の復元後にCRを変換する。
    // 以前からこの経路を使う本文は、保存済み本文・ハッシュとの互換性を保つため変換順を維持する。
    body = normalizeCommonDatBody(body, normalizeCarriageReturns = formatMode == DatBodyFormatMode.LEGACY_COMMON)
    if (tagPattern.containsMatchIn(body)) body = tagPattern.replace(body, "")
    val decoded = decodeHtmlEntities(body)
    return if (formatMode == DatBodyFormatMode.DECODE_FIRST_COMMON && decoded.contains('\r')) {
      carriageReturnPattern.replace(decoded, "\n")
    } else decoded
  }
  body = datBreakPattern.replace(body, "\n")
  body = datHorizontalRulePattern.replace(body, "\n")
  body = datAnchorPattern.replace(body, "$1")
  body = tagPattern.replace(body, "")
  return carriageReturnPattern.replace(decodeHtmlEntities(body), "\n")
}

/** タグ開始位置だけを辿り、従来の接頭辞条件とCR変換順を本文の重複走査なしで分類する。 */
private fun classifyDatBodyFormatting(body: String): DatBodyFormatMode {
  var offset = body.indexOf('<')
  var hadOpeningBPrefix = false
  while (offset >= 0 && offset + 1 < body.length) {
    when (body[offset + 1].lowercaseChar()) {
      'a' -> return DatBodyFormatMode.REGEX
      'b' -> hadOpeningBPrefix = true
      'h' -> if (body.regionMatches(offset, "<hr", 0, 3, ignoreCase = true)) return DatBodyFormatMode.REGEX
      'n' -> if (body.regionMatches(offset, "<name", 0, 5, ignoreCase = true)) return DatBodyFormatMode.REGEX
      '/' -> {
        if (
          body.regionMatches(offset, "</b", 0, 3, ignoreCase = true) ||
          body.regionMatches(offset, "</name", 0, 6, ignoreCase = true)
        ) return DatBodyFormatMode.REGEX
      }
    }
    offset = body.indexOf('<', offset + 1)
  }
  return if (hadOpeningBPrefix) DatBodyFormatMode.DECODE_FIRST_COMMON else DatBodyFormatMode.LEGACY_COMMON
}

/** 頻出する改行タグを単一走査で変換し、旧高速経路だけはCRの先行変換も維持する。 */
private fun normalizeCommonDatBody(value: String, normalizeCarriageReturns: Boolean): String {
  val normalized = StringBuilder(value.length)
  var offset = 0
  var copiedStart = 0
  while (offset < value.length) {
    if (value[offset] == ' ' && offset + 1 < value.length) {
      val tagEnd = simpleVoidTagEnd(value, offset + 1, 'b', 'r')
      if (tagEnd >= 0 && tagEnd < value.length && value[tagEnd] == ' ') {
        normalized.append(value, copiedStart, offset)
        normalized.append('\n')
        offset = tagEnd + 1
        copiedStart = offset
        continue
      }
    }
    if (value[offset] == '<') {
      val tagEnd = simpleVoidTagEnd(value, offset, 'b', 'r')
      if (tagEnd >= 0) {
        normalized.append(value, copiedStart, offset)
        normalized.append('\n')
        offset = tagEnd
        copiedStart = offset
        continue
      }
    }
    if (normalizeCarriageReturns && value[offset] == '\r') {
      normalized.append(value, copiedStart, offset)
      normalized.append('\n')
      offset += if (value.getOrNull(offset + 1) == '\n') 2 else 1
      copiedStart = offset
      continue
    }
    offset += 1
  }
  return if (copiedStart == 0) value else normalized.append(value, copiedStart, value.length).toString()
}

/** `<br>`, `<br />`など単純な空要素なら終了直後を返す。 */
private fun simpleVoidTagEnd(value: String, start: Int, firstName: Char, secondName: Char): Int {
  if (
    start + 3 > value.length ||
    value[start] != '<' ||
    !value[start + 1].equals(firstName, ignoreCase = true) ||
    !value[start + 2].equals(secondName, ignoreCase = true)
  ) {
    return -1
  }
  var offset = start + 3
  // 従来のJava Regexの\\sと同じASCII空白だけを受理し、Unicode空白付きタグの意味を変えない。
  while (offset < value.length && (value[offset] == ' ' || value[offset] in '\t'..'\r')) offset += 1
  if (value.getOrNull(offset) == '/') offset += 1
  return if (value.getOrNull(offset) == '>') offset + 1 else -1
}

/** 名前付き・数値HTML文字参照をJS実装と同じ順で復元する。 */
private fun decodeHtmlEntities(value: String): String {
  if (!value.contains('&')) return value
  val ampDecoded = replaceAmpEntities(value)
  val decoded = StringBuilder(ampDecoded.length)
  var offset = 0
  while (offset < ampDecoded.length) {
    if (ampDecoded[offset] != '&') {
      val nextEntity = ampDecoded.indexOf('&', offset).let { if (it < 0) ampDecoded.length else it }
      decoded.append(ampDecoded, offset, nextEntity)
      offset = nextEntity
      continue
    }
    val named = when {
      ampDecoded.regionMatches(offset, "&lt;", 0, 4, ignoreCase = true) -> '<' to 4
      ampDecoded.regionMatches(offset, "&gt;", 0, 4, ignoreCase = true) -> '>' to 4
      ampDecoded.regionMatches(offset, "&quot;", 0, 6, ignoreCase = true) -> '"' to 6
      ampDecoded.regionMatches(offset, "&apos;", 0, 6, ignoreCase = true) -> '\'' to 6
      ampDecoded.regionMatches(offset, "&#39;", 0, 5, ignoreCase = true) -> '\'' to 5
      ampDecoded.regionMatches(offset, "&nbsp;", 0, 6, ignoreCase = true) -> '\u00a0' to 6
      else -> null
    }
    if (named != null) {
      decoded.append(named.first)
      offset += named.second
      continue
    }
    val numericEnd = appendNumericEntityOrNull(decoded, ampDecoded, offset)
    if (numericEnd >= 0) {
      offset = numericEnd
      continue
    }
    decoded.append('&')
    offset += 1
  }
  return decoded.toString()
}

/** `&amp;`だけを先に展開し、既存の段階的な文字参照復元順を維持する。 */
private fun replaceAmpEntities(value: String): String {
  val first = value.indexOf("&amp;", ignoreCase = true)
  if (first < 0) return value
  val decoded = StringBuilder(value.length)
  var offset = 0
  var match = first
  while (match >= 0) {
    decoded.append(value, offset, match).append('&')
    offset = match + 5
    match = value.indexOf("&amp;", offset, ignoreCase = true)
  }
  return decoded.append(value, offset, value.length).toString()
}

/** 数値文字参照なら復元して終了直後を返し、違う場合は-1を返す。 */
private fun appendNumericEntityOrNull(output: StringBuilder, value: String, start: Int): Int {
  if (value.getOrNull(start + 1) != '#') return -1
  var offset = start + 2
  val hexadecimal = value.getOrNull(offset)?.equals('x', ignoreCase = true) == true
  if (hexadecimal) offset += 1
  val digitsStart = offset
  while (offset < value.length && (value[offset] in '0'..'9' || hexadecimal && value[offset].lowercaseChar() in 'a'..'f')) {
    offset += 1
  }
  if (offset == digitsStart) return -1
  val codePoint = value.substring(digitsStart, offset).toIntOrNull(if (hexadecimal) 16 else 10)
  if (codePoint == null || !Character.isValidCodePoint(codePoint)) output.append('�')
  else output.appendCodePoint(codePoint)
  return if (value.getOrNull(offset) == ';') offset + 1 else offset
}

/** 自分レス互換ハッシュ用に時刻のミリ秒だけを除去する。 */
private fun removeDateMilliseconds(dateField: String): String {
  var dot = dateField.indexOf('.')
  while (dot >= 8) {
    val timeStart = dot - 8
    if (
      dateField[timeStart].isDigit() && dateField[timeStart + 1].isDigit() && dateField[timeStart + 2] == ':' &&
      dateField[timeStart + 3].isDigit() && dateField[timeStart + 4].isDigit() && dateField[timeStart + 5] == ':' &&
      dateField[timeStart + 6].isDigit() && dateField[timeStart + 7].isDigit() && dateField.getOrNull(dot + 1)?.isDigit() == true
    ) {
      var digitsEnd = dot + 1
      while (dateField.getOrNull(digitsEnd)?.isDigit() == true) digitsEnd += 1
      return dateField.removeRange(dot, digitsEnd)
    }
    dot = dateField.indexOf('.', dot + 1)
  }
  return dateField
}

/** 本文走査で互換ハッシュ、URL有無、明示改行ごとの文字幅を同時に集計する。 */
private fun createFingerprint(prefix: String, body: String): Fingerprint {
  var first = FIRST_HASH_SEED
  var second = SECOND_HASH_SEED
  for (character in prefix) {
    first = (first xor character.code) * FIRST_HASH_MULTIPLIER
    second = (second xor character.code) * SECOND_HASH_MULTIPLIER
  }

  var lineWidthUnits = 0
  var lineWidths: MutableList<Int>? = null
  val firstScheme = body.indexOf("://")
  var offset = 0
  while (offset < body.length) {
    val firstCodeUnit = body[offset].code
    val codePoint = if (firstCodeUnit in 0xd800..0xdbff) Character.codePointAt(body, offset) else firstCodeUnit
    first = (first xor firstCodeUnit) * FIRST_HASH_MULTIPLIER
    second = (second xor firstCodeUnit) * SECOND_HASH_MULTIPLIER
    offset += 1
    if (codePoint > 0xffff) {
      val secondCodeUnit = body[offset].code
      first = (first xor secondCodeUnit) * FIRST_HASH_MULTIPLIER
      second = (second xor secondCodeUnit) * SECOND_HASH_MULTIPLIER
      offset += 1
    }
    if (codePoint == '\n'.code) {
      if (lineWidths == null) lineWidths = ArrayList()
      lineWidths.add(lineWidthUnits)
      lineWidthUnits = 0
    } else {
      lineWidthUnits += estimateCodePointUnits(codePoint)
    }
  }
  lineWidths?.add(lineWidthUnits)
  return Fingerprint(
    finalizeHash(first, second),
    firstScheme >= 0,
    lineWidths ?: lineWidthUnits,
    collectHttpUrlRanges(body, firstScheme)
  )
}

/** 区切りの直前で成立する最初のHTTP表記を採用し、URL内に含まれる次の区切りは飛ばす。 */
private fun collectHttpUrlRanges(body: String, firstScheme: Int): List<Int> {
  if (firstScheme < 0) return emptyList()
  var ranges: MutableList<Int>? = null
  var scheme = firstScheme
  var nextStart = 0
  while (scheme >= 0) {
    for (start in maxOf(nextStart, scheme - 5)..(scheme - 3)) {
      if (body[start] !in "hHtT") continue
      val end = findHttpUrlEnd(body, start)
      if (end < 0) continue
      if (ranges == null) ranges = ArrayList()
      ranges.add(start)
      ranges.add(end)
      nextStart = end
      break
    }
    scheme = body.indexOf("://", maxOf(scheme + 3, nextStart))
  }
  return ranges ?: emptyList()
}

/** `h?ttps?://`から始まるURL候補なら、JavaScript正規表現と同じ終了直後を返す。 */
private fun findHttpUrlEnd(value: String, start: Int): Int {
  var offset = start
  if (value.getOrNull(offset)?.equals('h', ignoreCase = true) == true) offset += 1
  if (value.getOrNull(offset)?.equals('t', ignoreCase = true) != true) return -1
  offset += 1
  if (value.getOrNull(offset)?.equals('t', ignoreCase = true) != true) return -1
  offset += 1
  if (value.getOrNull(offset)?.equals('p', ignoreCase = true) != true) return -1
  offset += 1
  if (value.getOrNull(offset)?.equals('s', ignoreCase = true) == true) offset += 1
  if (value.getOrNull(offset) != ':' || value.getOrNull(offset + 1) != '/' || value.getOrNull(offset + 2) != '/') {
    return -1
  }
  offset += 3
  val contentStart = offset
  while (offset < value.length && !isHttpUrlTerminator(value[offset])) offset += 1
  return if (offset > contentStart) offset else -1
}

/** JavaScriptの`[^\s<>"']`からURL候補を終了させる文字だけを判定する。 */
private fun isHttpUrlTerminator(character: Char): Boolean =
  character == '<' || character == '>' || character == '"' || character == '\'' ||
    character == '\u0009' || character == '\u000A' || character == '\u000B' || character == '\u000C' ||
    character == '\u000D' || character == '\u0020' || character == '\u00A0' || character == '\u1680' ||
    character in '\u2000'..'\u200A' || character == '\u2028' || character == '\u2029' ||
    character == '\u202F' || character == '\u205F' || character == '\u3000' || character == '\uFEFF'

/** ヘッダー各欄を、表示設定に依存しない整数幅として固定順で集計する。 */
private fun createHeaderLayoutHint(
  index: Int,
  name: String,
  donguri: String,
  wacchoi: String,
  secondaryId: String,
  date: String,
  id: String
): List<Int> = listOf(
  estimateTextUnits(index.toString()),
  estimateTextUnits(name.ifEmpty { "名無しさん" }),
  estimateTextUnits(donguri),
  estimateTextUnits(wacchoi),
  estimateTextUnits(secondaryId),
  estimateTextUnits(date),
  estimateTextUnits(id)
)

/** 文字列を既存の初期高さ推定単位へ変換する。 */
private fun estimateTextUnits(value: String): Int {
  var units = 0
  var offset = 0
  while (offset < value.length) {
    val codePoint = Character.codePointAt(value, offset)
    units += estimateCodePointUnits(codePoint)
    offset += Character.charCount(codePoint)
  }
  return units
}

/** Unicodeコードポイントを既存の初期高さ推定単位へ変換する。 */
private fun estimateCodePointUnits(codePoint: Int): Int {
  if (codePoint == '\t'.code) return HALF_WIDTH_GLYPH_UNITS * 4
  if (codePoint <= 0x7f || codePoint in 0xff61..0xff9f) return HALF_WIDTH_GLYPH_UNITS
  if (
    codePoint < 0x300 ||
    codePoint in 0x3041..0x3096 ||
    codePoint in 0x30a0..0x30ff ||
    codePoint in 0x3400..0x4dbf ||
    codePoint in 0x4e00..0x9fff ||
    codePoint in 0xac00..0xd7af
  ) {
    return FULL_WIDTH_GLYPH_UNITS
  }
  return if (isUnicodeMark(codePoint)) 0 else FULL_WIDTH_GLYPH_UNITS
}

/** JavaのUnicode分類から結合文字3種を判定する。 */
private fun isUnicodeMark(codePoint: Int): Boolean = when (Character.getType(codePoint)) {
  Character.NON_SPACING_MARK.toInt(),
  Character.COMBINING_SPACING_MARK.toInt(),
  Character.ENCLOSING_MARK.toInt() -> true
  else -> false
}

/** 2系統の32bit状態を既存のv2ハッシュ文字列へ確定する。 */
private fun finalizeHash(first: Int, second: Int): String {
  val mixedFirst =
    ((first xor (first ushr 16)) * FINALIZE_FIRST_MULTIPLIER) xor
      ((second xor (second ushr 13)) * FINALIZE_SECOND_MULTIPLIER)
  val mixedSecond =
    ((second xor (second ushr 16)) * FINALIZE_FIRST_MULTIPLIER) xor
      ((mixedFirst xor (mixedFirst ushr 13)) * FINALIZE_SECOND_MULTIPLIER)
  return buildString(19) {
    append("v2-")
    for (shift in 28 downTo 0 step 4) append("0123456789abcdef"[(mixedSecond ushr shift) and 15])
    for (shift in 28 downTo 0 step 4) append("0123456789abcdef"[(mixedFirst ushr shift) and 15])
  }
}
