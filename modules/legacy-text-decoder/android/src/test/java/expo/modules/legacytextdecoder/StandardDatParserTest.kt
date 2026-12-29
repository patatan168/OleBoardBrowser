package expo.modules.legacytextdecoder

import org.junit.Assert.assertEquals
import org.junit.Assert.fail
import org.junit.Assert.assertTrue
import org.junit.Test

class StandardDatParserTest {
  @Test
  fun preservesLongTextAroundAdjacentBreaksAndEntities() {
    val plain = "長文😀が".repeat(512)
    val cases = listOf(
      "$plain<br><br>$plain" to "$plain\n\n$plain",
      "$plain  <BR />  $plain" to "$plain \n $plain",
      "$plain\r\r$plain" to "$plain\n\n$plain",
      "$plain&amp;lt;&AMP;gt;&#x1f600;&#39;&unknown;&$plain" to "$plain<>😀'&unknown;&$plain",
      "$plain&amp;amp;&nbsp;$plain" to "$plain&amp;\u00a0$plain",
      "&#9775&#xFE0F / &#9775; / ?&#9775; / &#x" to "☯️ / ☯ / ?☯ / &#x",
      "$plain&broken" to "$plain&broken",
      "$plain&lt;br&gt;" to "$plain<br>"
    )
    for ((rawBody, expected) in cases) {
      assertEquals(expected, parseDatNative("名<><>date<> $rawBody <>title\n", 0).single().body)
    }
  }

  @Test
  fun asciiUrlStartMatchesCaseInsensitiveComparisonForEveryCodeUnit() {
    val matches = (0..0xffff).filter { code ->
      val character = code.toChar()
      character.equals('h', ignoreCase = true) || character.equals('t', ignoreCase = true)
    }
    assertEquals(listOf('H'.code, 'T'.code, 'h'.code, 't'.code), matches)
  }

  @Test
  fun preservesAsciiUrlStartsAndRejectsSimilarUnicodeLetters() {
    for (prefix in listOf("http", "HTTP", "ttps", "TTPS")) {
      val body = "日本語😀 $prefix://example.com/image.png 末尾"
      val post = parseDatNative("名<><>date<>$body<>title\n", 0).single()
      val start = body.indexOf(prefix)
      assertEquals(listOf(start, body.indexOf(' ', start)), post.bodyUrlRanges)
    }
    for (prefix in listOf("Ｈ", "ℍ", "Н", "Η", "Ｔ", "Τ")) {
      val post = parseDatNative("名<><>date<>${prefix}ttps://example.com/image.png<>title\n", 0).single()
      // 先頭がASCIIでない場合でも、続くttps://は従来どおり独立した候補になる。
      assertEquals(listOf(1, post.body.length), post.bodyUrlRanges)
    }
  }

  @Test
  fun preservesJsonEscapesBesideLongUnicodeRuns() {
    val body = "長文😀".repeat(128) + "\"\\\b\u000c\t\u0000\u001f" + "末尾😀".repeat(128)
    val expected = "長文😀".repeat(128) + "\\\"\\\\\\b\\f\\t\\u0000\\u001f" + "末尾😀".repeat(128)

    val json = parseDatNativeJson("名<><>date<>$body<>title\n", 0)

    assertTrue(json.contains("\"$expected\""))
  }

  @Test
  fun preservesLongPreviewRowsAndAppendIndexesAcrossWorkers() {
    val lines = (0 until 65).map { index ->
      "名前$index<>sage<>2026/09/09(水) 12:34:56 ID:test$index<>" +
        "長文と文字参照&amp;と改行<br>".repeat(48) +
        " https://example.com/$index.png <>title\n"
    }
    val expected = lines.mapIndexed { index, line -> parseDatNative(line, 256 + index).single() }

    assertEquals(expected, parseDatNative(lines.joinToString(""), 256))
  }

  @Test
  fun cancelsBeforeCompletingAllRows() {
    val datText = buildString {
      repeat(1_000) { append("name<><>date<>body <>title\n") }
    }
    var checks = 0

    try {
      parseDatNative(datText, 0) {
        checks += 1
        checks >= 8
      }
      fail("cancelled parser must throw")
    } catch (_: DatParseCancelledException) {
      assertTrue(checks >= 8)
    }
  }

  @Test
  fun parsesCommonStandardDatExactly() {
    val datText =
      "名無しさん  </b>( ﾜｯﾁｮｲ 83b5-38a9 )<b><>sage<>" +
        "2026/08/20(木) 12:34:56.78 ID:abc123<>" +
        " &gt;&gt;1<br>😀か&#12441; https://example.com <>title\n"

    val posts = parseDatNative(datText, 7)
    assertEquals(1, posts?.size)
    assertEquals(
      NativeDatPost(
        index = 8,
        name = "名無しさん",
        mail = "sage",
        date = "2026/08/20(木) 12:34:56.78",
        id = "abc123",
        secondaryId = "",
        body = ">>1\n😀が https://example.com",
        bodyHasUrlScheme = true,
        bodyLayoutHint = listOf(165, 1300),
        hash = "v2-3aaa72ecc759a985",
        wacchoi = "ﾜｯﾁｮｲ 83b5-38a9",
        donguri = "",
        headerLayoutHint = listOf(55, 500, 0, 825, 0, 1420, 330),
        bodyUrlRanges = listOf(9, 28)
      ),
      posts?.single()
    )
  }

  @Test
  fun stripsBoardSpecificHtmlTagsButKeepsTheirText() {
    val post = parseDatNative(
      "名<><>date<> <span class=\"AA\"><font color=\"red\">本文</font></span><br>2行目 <>title\n",
      0
    ).single()

    assertEquals("本文\n2行目", post.body)
  }

  @Test
  fun keepsEscapedAngleBracketsAndComparisonText() {
    val escaped = parseDatNative("名<><>date<> &lt;span&gt;本文&lt;/span&gt; <>title\n", 0).single()
    val comparison = parseDatNative("名<><>date<> 1 < 2 > 0 <>title\n", 0).single()

    assertEquals("<span>本文</span>", escaped.body)
    assertEquals("1 < 2 > 0", comparison.body)
  }

  @Test
  fun normalizesBreakTagsWithoutChangingSpacesOrTagBoundaries() {
    val cases = listOf(
      "先頭<br>末尾" to "先頭\n末尾",
      "先頭<BR>末尾" to "先頭\n末尾",
      "先頭<bR />末尾" to "先頭\n末尾",
      "先頭<br\t/>末尾" to "先頭\n末尾",
      "先頭<br\u000B>末尾" to "先頭\n末尾",
      "先頭<br\u000C>末尾" to "先頭\n末尾",
      "先頭  <br>  末尾" to "先頭 \n 末尾",
      "先頭<br class=\"line\">末尾" to "先頭末尾",
      "先頭<br / >末尾" to "先頭末尾",
      "先頭<b>太字<br>末尾" to "先頭太字\n末尾",
      "先頭<B class=\"bold\">太字</B><br>末尾" to "先頭太字\n末尾",
      "先頭<bravo>末尾" to "先頭末尾",
      "先頭<br未完の文字列" to "先頭<br未完の文字列",
      "先頭&lt;br&gt;<br>末尾" to "先頭<br>\n末尾",
      "先頭 <hr> <a href=\"https://example.com\">リンク</a><br>末尾" to "先頭\nリンク\n末尾"
    )
    cases.forEach { (rawBody, expected) ->
      val actual = parseDatNative("名<><>date<> $rawBody <>title\n", 0).single()
      assertEquals(rawBody, expected, actual.body)
    }
  }

  @Test
  fun keepsRegexCarriageReturnOrderForNewlyAcceptedBreakBodies() {
    val cases = listOf(
      "a<br>&#13;b" to "a\n\nb",
      "a<br>\r&#10;b" to "a\n\nb",
      "a<br>&#13;\r" to "a\n\n\n",
      "a<br>&amp;#13;&#10;b" to "a\n\nb",
      "a<br>&#x0d;&#x0a;b" to "a\n\nb",
      "a<b>&#13;b" to "a\nb",
      "a<br\r>b" to "a\nb"
    )
    cases.forEach { (rawBody, expected) ->
      assertEquals(rawBody, expected, parseDatNative("名<><>date<> $rawBody <>title\n", 0).single().body)
    }
    assertEquals("a\rb", parseDatNative("名<><>date<> a&#13;b <>title\n", 0).single().body)
    assertEquals("a\n\nb", parseDatNative("名<><>date<> a\r&#10;b <>title\n", 0).single().body)
  }

  @Test
  fun keepsLegacyRegexHandlingOfNonAsciiBreakWhitespace() {
    val legacyLiteralWhitespace = listOf('\u001C', '\u00A0', '\u3000', '\uFEFF')
    legacyLiteralWhitespace.forEach { whitespace ->
      val body = "a<br${whitespace}>b"
      assertEquals("U+${whitespace.code.toString(16)}", body, parseDatNative("名<><>date<> $body <>title\n", 0).single().body)
    }
  }

  @Test
  fun keepsPrefixClassificationForIncompleteAndConsecutiveAngleBrackets() {
    val cases = listOf(
      "a<&#13;b" to "a<\rb",
      "a<<br>&#13;b" to "a<\n\nb",
      "a<B&#13;b" to "a<B\nb",
      "a<A&#13;b" to "a<A\nb",
      "a<Hr&#13;b" to "a<Hr\nb",
      "a<NAME&#13;b" to "a<NAME\nb",
      "a</B&#13;b" to "a</B\nb",
      "a</NAME&#13;b" to "a</NAME\nb",
      "a<namer>&#13;b" to "a\nb",
      "a<normal>&#13;b" to "a\rb",
      "a<hour>&#13;b" to "a\rb",
      "a&lt;br&gt;&#13;b" to "a<br>\rb"
    )
    cases.forEach { (rawBody, expected) ->
      assertEquals(rawBody, expected, parseDatNative("名<><>date<> $rawBody <>title\n", 0).single().body)
    }
  }

  @Test
  fun collectsHeaderWidthsAndUtf16HttpUrlRanges() {
    val post = parseDatNative(
      "か&#12441;😀<><>2026/08/25(火) 12:00:00 ID:abc123<>" +
        " 😀 https://example.com/a.jpg\u00a0TTPS://example.com/v.mp4<終 <>title\n",
      0
    ).single()

    assertEquals(listOf(55, 200, 0, 0, 0, 1255, 330), post.headerLayoutHint)
    assertEquals(
      listOf("https://example.com/a.jpg", "TTPS://example.com/v.mp4"),
      post.bodyUrlRanges.chunked(2).map { post.body.substring(it[0], it[1]) }
    )
  }

  @Test
  fun matchesEcmaScriptHttpUrlCandidateBoundaries() {
    val schemeBody =
      "😀HTTP://example.com/image.jpg、 TTPS://example.com/movie.mp4\u00a0https://example.com/page<末尾"
    val schemePost = parseDatNative("名<><>date<> $schemeBody <>title\n", 0).single()
    assertEquals(
      listOf(
        "HTTP://example.com/image.jpg、",
        "TTPS://example.com/movie.mp4",
        "https://example.com/page"
      ),
      schemePost.bodyUrlRanges.chunked(2).map { schemePost.body.substring(it[0], it[1]) }
    )
    assertEquals(2, schemePost.bodyUrlRanges.first())

    val terminators = listOf(
      '\u0009', '\u000B', '\u000C', '\u0020', '\u00A0', '\u1680', '\u2000', '\u2001', '\u2002',
      '\u2003', '\u2004', '\u2005', '\u2006', '\u2007', '\u2008', '\u2009', '\u200A', '\u2028',
      '\u2029', '\u202F', '\u205F', '\u3000', '\uFEFF', '<', '>', '"', '\''
    )
    terminators.forEach { terminator ->
      val post = parseDatNative("名<><>date<> 😀https://example.com/a${terminator}tail <>title\n", 0).single()
      val candidates = post.bodyUrlRanges.chunked(2).map { post.body.substring(it[0], it[1]) }
      assertEquals("terminator U+${terminator.code.toString(16)}", listOf("https://example.com/a"), candidates)
    }

    val lineBreakPost = parseDatNative(
      "名<><>date<> https://example.com/a<br>tail\rhttps://example.com/b <>title\n",
      0
    ).single()
    assertEquals(
      listOf("https://example.com/a", "https://example.com/b"),
      lineBreakPost.bodyUrlRanges.chunked(2).map { lineBreakPost.body.substring(it[0], it[1]) }
    )

    val invalidPost = parseDatNative("名<><>date<> ftp://example.com http:// https:// <>title\n", 0).single()
    assertEquals(emptyList<Int>(), invalidPost.bodyUrlRanges)
  }

  @Test
  fun parsesShitarabaAndMachiNumberedFormats() {
    val shitaraba = parseDatNative(
      "3<>名無しさん</b> (ﾜｯﾁｮｲ 83b5-38a9)<b><><>2024/07/07(日) 10:11:47<>本文<br>2行目<><>eabVrlpQ00\n",
      40
    ).single()
    assertEquals(3, shitaraba.index)
    assertEquals("名無しさん", shitaraba.name)
    assertEquals("ﾜｯﾁｮｲ 83b5-38a9", shitaraba.wacchoi)
    assertEquals("eabVrlpQ00", shitaraba.id)
    assertEquals("本文\n2行目", shitaraba.body)

    val machi = parseDatNative(
      "387<>なまら名無し<><>2026/08/17(月) 12:34:56 ID:AbCdEf12<>長文<br>画像 https://example.com/a.jpg\n",
      0
    ).single()
    assertEquals(387, machi.index)
    assertEquals("AbCdEf12", machi.id)
    assertEquals(true, machi.bodyHasUrlScheme)
  }

  @Test
  fun acceptsNumericNameInStandardDat() {
    val posts = parseDatNative("4000<><>Over 3999 Thread<> 終わりでよ <>title\n", 0)

    assertEquals(1, posts?.size)
    assertEquals("4000", posts?.single()?.name)
    assertEquals("Over 3999 Thread", posts?.single()?.date)
  }

  @Test
  fun parsesDonguriAndMultipleIdentityGroups() {
    val haruhi = parseDatNative(
      "名無しさん@転載禁止 </b>(0)<b> </b>(ﾜｯﾁｮｲ-p riPb-zoBm)<b> </b>(a70e005)<b><><>date<>body\n",
      0
    ).single()
    assertEquals("名無しさん@転載禁止 (0)", haruhi.name)
    assertEquals("名無しさん", haruhi.nameIndexName)
    assertEquals("ﾜｯﾁｮｲ-p riPb-zoBm", haruhi.wacchoi)
    assertEquals("a70e005", haruhi.secondaryId)

    val haruhiCap = parseDatNative(
      "はるひ ★@転載禁止 </b>(新規d)<b> </b>(ﾜｯﾁｮｲ-p riPb-zoBm)<b><><>date<>body\n",
      0
    ).single()
    assertEquals("はるひ ★@転載禁止 (新規d)", haruhiCap.name)
    assertEquals("はるひ ★", haruhiCap.nameIndexName)

    val donguri = parseDatNative(
      "ななしさん</b> <span style=\"color:green;\">警備員[Lv.288][UR武][UR防][木]</span><b> <small></small> </b>(ﾜｯﾁｮｲ a5b6-Cf4w)<b><><>date<>body\n",
      0
    ).single()
    assertEquals("ななしさん", donguri.name)
    assertEquals("警備員[Lv.288][UR武][UR防][木]", donguri.donguri)
    assertEquals("ﾜｯﾁｮｲ a5b6-Cf4w", donguri.wacchoi)

    val outage = parseDatNative("名無しさん</b> ころころ<b><><>date<>body\n", 0).single()
    assertEquals("名無しさん", outage.name)
    assertEquals("ころころ", outage.donguri)
  }

  @Test
  fun separatesPuniStatusFromNameIndexOnly() {
    val status = "レタス </b>&#x1f425;<b> </b> (ﾐｯｷｰ abcd-efgh)<b> </b> (R)<b>"
    val post = parseDatNative("$status<><>date<>body", 0).single()
    assertEquals("レタス 🐥  (R)", post.name)
    assertEquals("レタス", post.nameIndexName)
    assertEquals("ﾐｯｷｰ abcd-efgh", post.wacchoi)
    for (decoration in listOf("</b>【レベル:536】<b></b>【総カキコ数:28990】<b>", " </b>☭<b></b>(ﾜｯﾁｮｲ abcd-efgh)<b>")) {
      assertEquals("固定名", parseDatNative("固定名$decoration<><>date<>body", 0).single().nameIndexName)
    }
    assertEquals(null, parseDatNative("レタス🐥<><>date<>body", 0).single().nameIndexName)
  }

  @Test
  fun serializesPostsAsOneEscapedJsonPayload() {
    val json = parseDatNativeJson("名\"\\<><>date<> 本文<br>2行目 <>title\n", 0)

    assertTrue(json.startsWith("{\"posts\":[[1,\"名\\\"\\\\\""))
    assertTrue(json.contains("\"本文\\n2行目\""))
    assertTrue(json.endsWith("}"))
    assertTrue(json.contains("\"nativeDurationMs\":"))
    assertTrue(json.contains("],\"initialLayoutHintSchemaVersion\":1,"))
    assertTrue(json.contains(",[55,210,0,0,0,220,0],[],null]]"))
  }

  @Test
  fun compactRowsRestoreTheSameBodiesAndHashesAcrossWorkers() {
    val longText = "日本語😀と結合文字が".repeat(10)
    val lines = listOf(
      "名前😀<><>日付<> $longText <>題名",
      "名前<><>日付<> &gt;&gt;123$longText<br>末尾&amp;続き <>",
      "名前<><>日付<> 長文&amp;$longText <>",
      "名前<><>日付<> 短文 <>",
      "37<>名前<>sage<>2026/01/01<>$longText<>題名<>ID"
    )
    val dat = List(600) { lines[it % lines.size] }.joinToString("\r\n\n")
    val compact = parseDatNative(dat, 31, useBodySources = true)
    val legacy = parseDatNative(dat, 31)
    assertEquals(legacy, compact.map { it.copy(bodySource = null) })
    assertEquals(null, compact[2].bodySource)
    assertEquals(null, compact[3].bodySource)
    assertEquals(360, compact.count { it.bodySource != null })
    for (post in compact) {
      val source = post.bodySource ?: continue
      assertEquals(post.body, source.prefix + dat.substring(source.start, source.end) + source.suffix)
    }
    val json = parseDatNativeJson(lines[1], 31, useBodySources = true)
    val ref = parseDatNative(lines[1], 31, useBodySources = true).single().bodySource!!
    assertTrue(json.contains("[${ref.start},${ref.end},\">>\",\"\\n末尾&続き\"]"))
    assertTrue(parseDatNativeJson(lines[1], 31).contains(longText))
  }
}
