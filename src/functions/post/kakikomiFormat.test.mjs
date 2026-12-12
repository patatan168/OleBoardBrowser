import assert from "node:assert/strict";
import test from "node:test";
import { formatKakikomiEntry } from "./kakikomiFormat.ts";

test("投稿をJane Xeno互換のkakikomi.txt形式へ変換する", () => {
  const postedAt = new Date(2026, 7, 24, 9, 5, 7).getTime();
  assert.equal(
    formatKakikomiEntry({
      postedAt,
      subject: "テストスレッド",
      url: "https://example.com/test/read.cgi/board/123/",
      name: "名無しさん",
      mail: "sage",
      body: "1行目\n2行目\n\n",
    }),
    [
      "--------------------------------------------",
      "Date   : 26/08/24 09:05:07",
      "Subject: テストスレッド",
      "URL    : https://example.com/test/read.cgi/board/123/",
      "FROM   : 名無しさん",
      "MAIL   : sage",
      "",
      "1行目",
      "2行目",
      "",
      "",
    ].join("\r\n"),
  );
});

test("名前とメールが空でもフィールドと投稿間の空行を維持する", () => {
  const first = formatKakikomiEntry({
    postedAt: new Date(2026, 0, 2, 3, 4, 5).getTime(),
    subject: "新規スレッド",
    url: "https://example.com/board/",
    name: "",
    mail: "",
    body: "本文",
  });
  const second = formatKakikomiEntry({
    postedAt: new Date(2026, 0, 2, 3, 4, 6).getTime(),
    subject: "新規スレッド",
    url: "https://example.com/board/",
    name: "",
    mail: "",
    body: "次の本文",
  });
  assert.match(first, /FROM {3}: \r\nMAIL {3}: \r\n\r\n本文\r\n\r\n$/u);
  assert.match(`${first}${second}`, /本文\r\n\r\n--------------------------------------------\r\nDate/u);
});
