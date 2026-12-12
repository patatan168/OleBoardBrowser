import assert from "node:assert/strict";
import test from "node:test";
import {
  getBoardDisplayName,
  getBoardFallbackName,
  getBoardUrlKey,
  getIndexedBoardDisplayName,
  indexBoardOptions,
  mergeBoardOptions,
} from "./boardDisplay.ts";

test("板URLの末尾スラッシュ差を同じ板として扱う", () => {
  assert.equal(getBoardUrlKey("  https://example.com/news///  "), "https://example.com/news");
  assert.equal(getBoardUrlKey("https://example.com/news/"), "https://example.com/news");
  assert.equal(getBoardUrlKey("https://example.com/news"), "https://example.com/news");
});

test("板候補の索引は先勝ちと順序を維持し、未取得の板に保存名または短い名前を使う", () => {
  const index = indexBoardOptions(
    [{ url: "https://example.com/news/", name: " 正式名 " }],
    [
      { url: "https://example.com/news", name: "旧名" },
      { url: "https://example.com/archive", name: " 保存名 " },
      { url: "https://example.com/anime/" },
      { url: "  " },
    ],
  );
  assert.deepEqual(
    [...index.values()].map(({ name }) => name),
    ["正式名", "保存名", "anime"],
  );
  assert.equal(getIndexedBoardDisplayName("https://example.com/news", index, "旧名"), "正式名");
  assert.equal(getIndexedBoardDisplayName("https://example.com/missing/", index, " 過去の板 "), "過去の板");
});

test("既知の正式名を使い、未取得時もURLそのものは表示しない", () => {
  const boards = [{ name: "ニュース速報+", url: "https://example.com/news/" }];
  assert.equal(getBoardDisplayName("https://example.com/news", boards), "ニュース速報+");
  assert.equal(getBoardFallbackName("https://example.com/anime/"), "anime");
  assert.equal(getBoardFallbackName("not-a-url"), "名称不明の板");
});

test("板候補は先に渡した正式名を残してURL重複を除く", () => {
  assert.deepEqual(
    mergeBoardOptions(
      [{ name: "正式名", url: "https://example.com/news/" }],
      [{ name: "旧名", url: "https://example.com/news" }],
    ),
    [{ name: "正式名", url: "https://example.com/news/" }],
  );
});
