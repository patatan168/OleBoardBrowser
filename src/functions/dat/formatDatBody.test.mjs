import assert from "node:assert/strict";
import test from "node:test";
import { formatDatBody } from "./formatDatBody.ts";

test("両端から半角空白を1文字ずつ除き、それ以外の空白は維持する", () => {
  assert.equal(formatDatBody(" "), "");
  assert.equal(formatDatBody("  AA  "), " AA ");
  assert.equal(formatDatBody("\t AA　"), "\t AA　");
});

test("文字参照から復元したCRも、タグの有無にかかわらず改行に揃える", () => {
  assert.equal(formatDatBody(" &gt;&gt;1&#13;\n返信 "), ">>1\n返信");
  assert.equal(formatDatBody(" &lt;br&gt;&#13;続き "), "<br>\n続き");
});

test("板固有のHTMLタグを表示せず内側の本文を残す", () => {
  assert.equal(formatDatBody(' <span class="AA"><font color="red">本文</font></span><br>2行目 '), "本文\n2行目");
});

test("HTML文字参照で投稿された山括弧は本文として残す", () => {
  assert.equal(formatDatBody(" &lt;span&gt;本文&lt;/span&gt; "), "<span>本文</span>");
});

test("HTMLタグではない比較表現は削除しない", () => {
  assert.equal(formatDatBody(" 1 < 2 > 0 "), "1 < 2 > 0");
});

test("セミコロンを省いた十進・十六進の文字参照でも異体字セレクターを復元する", () => {
  assert.equal(formatDatBody(" &#9775&#xFE0F / &#9775; / ?&#9775; / &#x "), "☯️ / ☯ / ?☯ / &#x");
});
