import assert from "node:assert/strict";
import test from "node:test";
import {
  findNextThreadCandidates,
  getNextThreadTitleSimilarity,
  normalizeNextThreadSeriesTitle,
} from "./nextThreadSearch.ts";

const boardUrl = "https://example.com/board/";
const resolveThreadUrl = (rawUrl) => {
  const match = rawUrl.match(/\/test\/read\.cgi\/board\/(\d+)/u);
  return match
    ? {
        boardUrl,
        threadKey: match[1],
        threadUrl: `https://example.com/test/read.cgi/board/${match[1]}/`,
      }
    : null;
};

test("末尾の括弧書きと連番を除いて次スレのシリーズ名を比較する", () => {
  assert.equal(normalizeNextThreadSeriesTitle("作品スレ Part 12【前半】"), "作品スレpart");
  assert.ok(getNextThreadTitleSimilarity("作品スレ Part 12【前半】", "作品スレ Part 13【後半】") > 0.9);
});

test("題名の重複する二文字組は出現回数まで数え、一文字や空の題名も扱う", () => {
  assert.equal(getNextThreadTitleSimilarity("aaaa", "aaa"), 4 / 5);
  assert.equal(getNextThreadTitleSimilarity("aaa", "aaaa"), 4 / 5);
  assert.equal(getNextThreadTitleSimilarity("Ａ", "a"), 1);
  assert.equal(getNextThreadTitleSimilarity("a", "aa"), 0);
  assert.equal(getNextThreadTitleSimilarity("１２", "１２"), 0);
});

test("直近レスで次スレと明示された同じ板のURLを最優先する", () => {
  const candidates = findNextThreadCandidates({
    currentTitle: "作品スレ 12【前半】",
    currentThreadUrl: "https://example.com/test/read.cgi/board/1700000000/",
    boardUrl,
    responses: [
      { index: 950, body: "似ているだけ https://example.com/test/read.cgi/board/1700000001/" },
      { index: 999, body: "次スレ\nhttps://example.com/test/read.cgi/board/1700000002/" },
    ],
    threads: [
      {
        key: "1700000001",
        title: "作品スレ 13【候補】",
        responseCount: 20,
        url: "https://example.com/test/read.cgi/board/1700000001/",
      },
      {
        key: "1700000002",
        title: "作品スレ 13【本スレ】",
        responseCount: 5,
        url: "https://example.com/test/read.cgi/board/1700000002/",
      },
    ],
    resolveThreadUrl,
  });

  assert.deepEqual(
    candidates.map((candidate) => [candidate.key, candidate.source, candidate.sourceResponseNumber]),
    [
      ["1700000002", "response", 999],
      ["1700000001", "title", null],
    ],
  );
});

test("現在より古いスレと別板URLを候補から除外する", () => {
  const candidates = findNextThreadCandidates({
    currentTitle: "作品スレ 12",
    currentThreadUrl: "https://example.com/test/read.cgi/board/1700000005/",
    boardUrl,
    responses: [{ index: 999, body: "次スレ https://other.example/test/read.cgi/other/1700000009/" }],
    threads: [
      {
        key: "1700000004",
        title: "作品スレ 13",
        responseCount: 10,
        url: "https://example.com/test/read.cgi/board/1700000004/",
      },
      {
        key: "1700000006",
        title: "無関係な雑談",
        responseCount: 2,
        url: "https://example.com/test/read.cgi/board/1700000006/",
      },
    ],
    resolveThreadUrl,
  });

  assert.deepEqual(candidates, []);
});
