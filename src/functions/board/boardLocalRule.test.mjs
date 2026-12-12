import assert from "node:assert/strict";
import test from "node:test";
import { formatBoardLocalRule, getBoardLocalRuleUrl } from "./boardLocalRule.ts";

test("板URL直下のhead.txtをローカルルール取得先にする", () => {
  assert.equal(
    getBoardLocalRuleUrl("https://example.5ch.net/test/?foo=1#top"),
    "https://example.5ch.net/test/head.txt",
  );
});

test("ローカルルールの改行とリンク先を保ってHTMLタグを除去する", () => {
  assert.equal(
    formatBoardLocalRule(
      '<center><b>板のルール</b></center><br><ul><li>禁止事項</li><li><a href="../guide.html">案内</a></li></ul>',
      "https://example.5ch.net/test/",
    ),
    "板のルール\n\n・禁止事項\n・案内（https://example.5ch.net/guide.html）",
  );
});

test("実行要素と危険なリンクを本文へ残さない", () => {
  assert.equal(
    formatBoardLocalRule('<script>alert(1)</script><a href="javascript:alert(1)">確認</a>', "https://example.com/"),
    "確認",
  );
});
