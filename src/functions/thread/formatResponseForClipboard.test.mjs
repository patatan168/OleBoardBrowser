import assert from "node:assert/strict";
import test from "node:test";
import {
  formatResponseForClipboard,
  formatResponseHeaderForClipboard,
  getResponseCopyText,
} from "./formatResponseForClipboard.ts";

const response = {
  index: 12,
  name: "名無しさん",
  donguri: "Lv.3",
  wacchoi: "ﾜｯﾁｮｲ 1234-abcd",
  date: "2026/08/17(月) 12:34:56.78",
  id: "MAIN1234",
  secondaryId: "SUB5678",
  body: "必要な本文です",
};

test("レスのIDだけをコピーできる", () => {
  assert.equal(getResponseCopyText(response, "id"), "MAIN1234");
});

test("レスの第2IDだけをコピーできる", () => {
  assert.equal(getResponseCopyText(response, "secondaryId"), "SUB5678");
});

test("レスのワッチョイだけをコピーできる", () => {
  assert.equal(getResponseCopyText(response, "wacchoi"), "ﾜｯﾁｮｲ 1234-abcd");
});

test("レスを直接開く閲覧URLをコピーできる", () => {
  assert.equal(
    getResponseCopyText(response, "url", "https://example.com/test/read.cgi/board/1234567890/12"),
    "https://example.com/test/read.cgi/board/1234567890/12",
  );
});

test("スレッドURLがない場合はレスURLをコピー対象なしとして扱う", () => {
  assert.equal(getResponseCopyText(response, "url"), null);
});

test("ID、第2ID、ワッチョイがない場合はコピー対象なしとして扱う", () => {
  assert.equal(getResponseCopyText({ ...response, id: "" }, "id"), null);
  assert.equal(getResponseCopyText({ ...response, secondaryId: "" }, "secondaryId"), null);
  assert.equal(getResponseCopyText({ ...response, wacchoi: "" }, "wacchoi"), null);
});

test("すべてコピーは従来のレス情報形式を維持する", () => {
  assert.equal(getResponseCopyText(response, "all"), formatResponseForClipboard(response));
  assert.equal(
    getResponseCopyText(response, "all"),
    "12 名無しさん Lv.3 (ﾜｯﾁｮｲ 1234-abcd) ID:SUB5678 2026/08/17(月) 12:34:56.78 ID:MAIN1234\n必要な本文です",
  );
});

test("メモ保存用に本文を含まないレスヘッダーを整形する", () => {
  assert.equal(
    formatResponseHeaderForClipboard(response),
    "12 名無しさん Lv.3 (ﾜｯﾁｮｲ 1234-abcd) ID:SUB5678 2026/08/17(月) 12:34:56.78 ID:MAIN1234",
  );
});
