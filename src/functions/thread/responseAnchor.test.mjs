import assert from "node:assert/strict";
import test from "node:test";
import {
  createResponseAnchorSourceIndexes,
  extractResponseAnchorTargets,
  findResponseIndexesReferringToTargets,
  parseResponseAnchorTargets,
  RESPONSE_ANCHOR_BLOCK_PATTERN_SOURCE,
  resolveResponseAnchorTargets,
} from "./responseAnchor.ts";

/** 本文表示と同じ正規表現で、最初の安価操作領域を取り出す。 */
function matchFirstAnchorBlock(body) {
  return body.match(new RegExp(RESPONSE_ANCHOR_BLOCK_PATTERN_SOURCE, "u"))?.[0] ?? null;
}

test("同じ行で空白区切りの複数安価を1つの操作対象にまとめる", () => {
  const block = matchFirstAnchorBlock(">>5 >>7");

  assert.equal(block, ">>5 >>7");
  assert.deepEqual(extractResponseAnchorTargets(block), [5, 7]);
});

test("複数安価で同じレス番号を繰り返しても表示対象を重複させない", () => {
  const block = matchFirstAnchorBlock(">>5 >>7 >>5　>>7");

  assert.equal(block, ">>5 >>7 >>5　>>7");
  assert.deepEqual(extractResponseAnchorTargets(block), [5, 7]);
});

test("単一・複数・範囲安価を同じ規則で解析する", () => {
  assert.deepEqual(parseResponseAnchorTargets(">>123"), [123]);
  assert.deepEqual(parseResponseAnchorTargets(">>5, 7、5"), [5, 7]);
  assert.deepEqual(parseResponseAnchorTargets(">>5-3, 8〜10"), [5, 4, 3, 8, 9, 10]);
  assert.deepEqual(parseResponseAnchorTargets(">>0"), []);
  assert.deepEqual(parseResponseAnchorTargets(">>5 の続き"), []);
});

test("文章を挟んだ安価は別々の操作対象として扱う", () => {
  assert.equal(matchFirstAnchorBlock(">>5 のあとに >>7"), ">>5");
});

test("訂正文は本文で後に書かれた安価からも返信として逆引きできる", () => {
  const targetsByResponse = new Map([[900, extractResponseAnchorTargets(">>854は>>836の間違い。")]]);

  assert.deepEqual(
    createResponseAnchorSourceIndexes([836, 854, 900], targetsByResponse),
    new Map([
      [854, [900]],
      [836, [900]],
    ]),
  );
});

test("未来レスへの安価も参照先のツリーへまとめる", () => {
  const targetsByResponse = new Map([
    [5, extractResponseAnchorTargets(">>8")],
    [6, extractResponseAnchorTargets(">>5")],
  ]);

  assert.deepEqual(
    createResponseAnchorSourceIndexes([5, 6, 8], targetsByResponse),
    new Map([
      [8, [5]],
      [5, [6]],
    ]),
  );
});

test("自己安価は参照ツリーを循環させない", () => {
  const targetsByResponse = new Map([[5, extractResponseAnchorTargets(">>5")]]);

  assert.deepEqual(createResponseAnchorSourceIndexes([5], targetsByResponse), new Map());
});

test("DAT解析済みの安価結果があれば本文を再走査しない", () => {
  assert.deepEqual(resolveResponseAnchorTargets(">>2", null), []);
  assert.deepEqual(resolveResponseAnchorTargets(">>2", [3]), [3]);
  assert.deepEqual(resolveResponseAnchorTargets(">>2", undefined), [2]);
});

test("自分宛て返信は解析済み安価を優先し、旧キャッシュだけ本文を解析する", () => {
  const items = [
    { index: 2, body: ">>1", anchorTargets: null },
    { index: 3, body: "本文とは異なる >>9", anchorTargets: [1] },
    { index: 4, body: "旧キャッシュの >>1" },
    { index: 5, body: ">>8", anchorTargets: [8] },
  ];

  assert.deepEqual(findResponseIndexesReferringToTargets(items, new Set([1])), new Set([3, 4]));
  assert.deepEqual(findResponseIndexesReferringToTargets(items, new Set()), new Set());
});
