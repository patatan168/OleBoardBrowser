/** 本文ワードの文字位置・重なり・Unicodeと検索マーカーの優先順位を検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { createBodyWordMarkers, mergeBodyWordMarkerParts } from "./bodyWordMarkers.ts";

test("通常ワードは正規表現として解釈せず、大小を無視して元のUTF-16位置を返す", () => {
  const marker = createBodyWordMarkers(["a+b", "😀", "か\u3099"], "yellow");
  const text = "A+B 前😀後 か\u3099";
  assert.deepEqual(marker.ranges(text), [
    { start: 0, end: 3 },
    { start: 5, end: 7 },
    { start: 9, end: 11 },
  ]);
  assert.equal(marker.ranges(text), marker.ranges(text));
  marker.clear();
  assert.deepEqual(marker.ranges(text), [
    { start: 0, end: 3 },
    { start: 5, end: 7 },
    { start: 9, end: 11 },
  ]);
});

test("長い語と別の開始位置で重なる語を統合して、文字列を失わない", () => {
  const marker = createBodyWordMarkers(["ab", "abcd", "bcde"], "yellow");
  assert.deepEqual(marker.ranges("abcde"), [{ start: 0, end: 5 }]);
  const parts = mergeBodyWordMarkerParts(
    "abcde",
    [
      { text: "a", start: 0, highlighted: false },
      { text: "bc", start: 1, highlighted: true },
      { text: "de", start: 3, highlighted: false },
    ],
    marker.ranges("abcde"),
  );
  assert.deepEqual(
    parts.map(({ text, kind }) => [text, kind]),
    [
      ["a", "marker"],
      ["bc", "search"],
      ["de", "marker"],
    ],
  );
  assert.equal(parts.map((part) => part.text).join(""), "abcde");
});

test("空の本文・未一致・空ワードでも停止し、解除後に古い一致を保持しない", () => {
  const marker = createBodyWordMarkers(["", " ", "word"], "yellow");
  assert.deepEqual(marker.ranges(""), []);
  assert.deepEqual(marker.ranges("none"), []);
  assert.deepEqual(marker.ranges("WORD"), [{ start: 0, end: 4 }]);
  assert.deepEqual(createBodyWordMarkers([], "yellow").ranges("WORD"), []);
});

/** 変更前の先読み照合を参照値とし、Unicodeの一致と128区間での打切りを比較する。 */
function originalRanges(words, text) {
  const patterns = [...new Set(words.map((word) => word.trim()).filter(Boolean))]
    .sort((left, right) => right.length - left.length)
    .map((word) => word.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&"));
  if (!patterns.length) return [];
  const expression = new RegExp(`(?=(${patterns.join("|")}))`, "giu");
  const ranges = [];
  for (let match = expression.exec(text); match; match = expression.exec(text)) {
    const start = match.index;
    const end = start + match[1].length;
    const previous = ranges.at(-1);
    if (previous && previous.end >= start) previous.end = Math.max(previous.end, end);
    else {
      if (ranges.length >= 128) break;
      ranges.push({ start, end });
    }
    expression.lastIndex = start + ((text.codePointAt(start) ?? 0) > 0xffff ? 2 : 1);
  }
  return ranges;
}

test("100語の共通接頭辞・正規表現記号・長い本文でも従来と同じ区間になる", () => {
  const words = Array.from({ length: 100 }, (_, i) => `${"A+[😀]".repeat(25)}${i}`);
  const marker = createBodyWordMarkers(words, "yellow");
  const miss = "a+[😀]".repeat(800);
  for (const text of [miss, `${miss}${words[10]}${words[99].toLowerCase()}${miss}`, "", "対象外".repeat(10000)]) {
    assert.deepEqual(marker.ranges(text), originalRanges(words, text));
  }
});

test("密な重なりと隣接一致を統合し、128区間目の延長後に打ち切る", () => {
  const words = ["a", "aaa", "ab", "bcd", "de", "😀😀", "😀x"];
  const text = `${"a".repeat(1000)} ${"ab ".repeat(126)}abcde 😀😀😀x`;
  const actual = createBodyWordMarkers(words, "yellow").ranges(text);
  assert.deepEqual(actual, originalRanges(words, text));
  assert.equal(actual.length, 128);
  assert.equal(actual.at(-1).end, "a".repeat(1000).length + 1 + "ab ".repeat(126).length + 5);
  assert.deepEqual(createBodyWordMarkers(words, "yellow").ranges("abcde😀😀😀x"), [{ start: 0, end: 12 }]);
});

test("Unicodeの大小・結合文字・サロゲートと重複を含む多数語を従来の照合と比較する", () => {
  const alphabet = [
    "a",
    "A",
    "k",
    "K",
    "s",
    "ſ",
    "σ",
    "ς",
    "Σ",
    "😀",
    "𐐀",
    "𐐨",
    "\ud800",
    "\udc00",
    "か",
    "\u3099",
    "[",
    "]",
    "\\",
    "+",
    "*",
    "|",
    ".",
    "\n",
    " ",
  ];
  let seed = 41;
  const next = (max) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % max;
  };
  const text = (length) => Array.from({ length }, () => alphabet[next(alphabet.length)]).join("");
  for (let trial = 0; trial < 250; trial++) {
    const words = Array.from({ length: trial % 2 ? 100 : 1 }, () => text(1 + next(12)));
    const body = `${text(150)}${words.join(" ")}${text(150)}`;
    assert.deepEqual(
      createBodyWordMarkers(words, "yellow").ranges(body),
      originalRanges(words, body),
      `trial=${trial}`,
    );
  }
});

test("本文キャッシュを128件に制限し、設定配列の変更と解放後に過去の結果を持ち込まない", () => {
  const words = ["word"];
  const marker = createBodyWordMarkers(words, "yellow");
  const first = marker.ranges("WORD");
  words[0] = "other";
  assert.equal(marker.ranges("WORD"), first);
  for (let i = 0; i < 128; i++) marker.ranges(`WORD ${i}`);
  const afterEviction = marker.ranges("WORD");
  assert.notEqual(afterEviction, first);
  assert.deepEqual(afterEviction, [{ start: 0, end: 4 }]);
  marker.clear();
  assert.notEqual(marker.ranges("WORD"), afterEviction);
  assert.deepEqual(marker.ranges("OTHER"), []);
});
