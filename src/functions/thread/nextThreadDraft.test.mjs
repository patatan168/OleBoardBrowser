import assert from "node:assert/strict";
import test from "node:test";
import { appendPreviousThreadReference } from "./nextThreadDraft.ts";

test("次スレ本文の末尾へ現在のスレタイと通常URLを追記する", () => {
  assert.equal(
    appendPreviousThreadReference(
      "引き継ぐ本文",
      "現在のスレッド 12",
      "https://example.com/test/read.cgi/board/1234567890/",
    ),
    "引き継ぐ本文\n現在のスレッド 12\nhttps://example.com/test/read.cgi/board/1234567890/",
  );
});

test("本文末尾の空行を除いて前スレ情報を直後へ追記する", () => {
  assert.equal(
    appendPreviousThreadReference("引き継ぐ本文\n\n", "現在のスレッド", "https://example.com/thread/123/"),
    "引き継ぐ本文\n現在のスレッド\nhttps://example.com/thread/123/",
  );
});

test("引き継ぐ本文が空なら前スレ情報だけを設定する", () => {
  assert.equal(
    appendPreviousThreadReference("", "現在のスレッド", "https://example.com/thread/123/"),
    "現在のスレッド\nhttps://example.com/thread/123/",
  );
});
