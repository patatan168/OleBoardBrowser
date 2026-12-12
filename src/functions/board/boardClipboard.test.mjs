import assert from "node:assert/strict";
import test from "node:test";
import { formatBoardForClipboard } from "./boardClipboard.ts";

test("板名とURLを二行でコピーできる形式へ整える", () => {
  assert.equal(
    formatBoardForClipboard({ name: "テスト板", url: "https://example.com/test/" }),
    "テスト板\nhttps://example.com/test/",
  );
});
