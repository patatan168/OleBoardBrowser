/** 通常文の描画省略が操作対象や検索強調を失わないことを検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { getPlainResponseBodyText } from "./responseBodyPlainText.ts";

test("通常文は空白・改行・Unicodeを変えず、空本文も直接表示する", () => {
  const text = "  本文😀\n末尾  ";
  assert.equal(getPlainResponseBodyText([{ type: "text", text }], "  "), text);
  assert.equal(getPlainResponseBodyText([], ""), "");
  assert.equal(getPlainResponseBodyText([{ type: "text", text: "" }], ""), "");
});

test("検索中は通常文も強調描画へ渡す", () => {
  assert.equal(getPlainResponseBodyText([{ type: "text", text: "本文" }], "本文"), null);
});

test("アンカー・URL・ID・ワッチョイは通常文に混ざっても操作可能な描画へ渡す", () => {
  for (const token of [
    { type: "anchor", text: ">>1", targets: [1] },
    { type: "url", link: { url: "https://example.com" } },
    { type: "identity", identityKind: "id", text: "ID:abc", value: "abc" },
    { type: "identity", identityKind: "wacchoi", text: "ﾜｯﾁｮｲ abcd", value: "ﾜｯﾁｮｲ abcd" },
  ]) {
    assert.equal(getPlainResponseBodyText([token], ""), null);
    assert.equal(getPlainResponseBodyText([{ type: "text", text: "前" }, token], ""), null);
  }
});
