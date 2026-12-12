/** 本文内ワッチョイ分割の一致範囲・文字順・キャッシュ再利用を検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { splitResponseTextByKnownWacchois } from "../src/functions/thread/responseBodyIdentity.ts";

test("重なるワッチョイは同じ開始位置の長い値を優先し、隣接した一致も保持する", () => {
  const known = new Set(["abc", "abcd", "bc"]);
  assert.deepEqual(splitResponseTextByKnownWacchois("前abcdabc後", known), [
    { text: "前" },
    { text: "abcd", wacchoi: "abcd" },
    { text: "abc", wacchoi: "abc" },
    { text: "後" },
  ]);
});

test("正規表現記号・絵文字・改行を元の文字列どおりに扱う", () => {
  const value = "(ﾜｯﾁｮｲ ab12-A+b.)";
  const known = new Set([value, "😀", ""]);
  const text = `前\n${value}😀後`;
  const result = splitResponseTextByKnownWacchois(text, known);
  assert.deepEqual(result, [
    { text: "前\n" },
    { text: value, wacchoi: value },
    { text: "😀", wacchoi: "😀" },
    { text: "後" },
  ]);
  assert.equal(result.map((part) => part.text).join(""), text);
});

test("一致・不一致・空本文を繰り返しても直前の検索位置を持ち越さない", () => {
  const known = new Set(["abc"]);
  for (let repeat = 0; repeat < 3; repeat++) {
    assert.deepEqual(splitResponseTextByKnownWacchois("abc", known), [{ text: "abc", wacchoi: "abc" }]);
    assert.deepEqual(splitResponseTextByKnownWacchois("本文だけ", known), [{ text: "本文だけ" }]);
    assert.deepEqual(splitResponseTextByKnownWacchois("", known), []);
  }
  assert.deepEqual(splitResponseTextByKnownWacchois("abc", new Set()), [{ text: "abc" }]);
});

test("先頭候補の正規表現記号もリテラルに扱い、一致内の別候補を重複表示しない", () => {
  const values = ["[ab]", "^x", "-y", "\\z", "]a", "😀x😀", "😀", "a\nb"];
  const text = `${"通常の長文。".repeat(200)} ${values.join(" ")} 末尾`;
  const parts = splitResponseTextByKnownWacchois(text, new Set(values));
  assert.equal(parts.map((part) => part.text).join(""), text);
  assert.deepEqual(
    parts.filter((part) => part.wacchoi).map((part) => part.wacchoi),
    values,
  );
});

test("文字順と最長一致は全探索による独立した分割結果と一致する", () => {
  const values = ["ab", "abc", "bc", "a+b", "[字]", "😀", "😀x", "\n字", ""];
  let seed = 1234567;
  const next = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed;
  };
  for (let trial = 0; trial < 300; trial++) {
    const known = new Set(values.filter(() => next() % 3 !== 0));
    const text = Array.from({ length: 20 }, () => [...values, "通常文", "x"][next() % 11]).join("");
    const candidates = [...known].filter(Boolean).sort((a, b) => b.length - a.length);
    const expected = [];
    let offset = 0;
    let plainStart = 0;
    while (offset < text.length) {
      const value = candidates.find((value) => text.startsWith(value, offset));
      if (!value) {
        offset += String.fromCodePoint(text.codePointAt(offset)).length;
        continue;
      }
      if (offset > plainStart) expected.push({ text: text.slice(plainStart, offset) });
      expected.push({ text: value, wacchoi: value });
      offset += value.length;
      plainStart = offset;
    }
    if (plainStart < text.length) expected.push({ text: text.slice(plainStart) });
    assert.deepEqual(splitResponseTextByKnownWacchois(text, known), expected);
  }
});
