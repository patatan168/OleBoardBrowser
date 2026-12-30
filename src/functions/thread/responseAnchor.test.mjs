import assert from "node:assert/strict";
import test from "node:test";
import {
  extractResponseAnchorTargets,
  findResponseIndexesReferringToTargets,
  indexResponseAnchors,
  mayHaveMultipleAnchorTargets,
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

/** 実際のポップアップと同じく、表示対象の順に逆引きを構築する。 */
function createResponseAnchorSourceIndexes(indexes, targets) {
  const existing = new Set(indexes);
  const sources = new Map();
  for (const index of indexes) indexResponseAnchors(index, targets.get(index) ?? [], existing, sources);
  return new Map(Array.from(sources, ([key, value]) => [key, typeof value === "number" ? [value] : value]));
}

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

test("1レス内の範囲・個別・複数行の安価を重複なく数え、超過時はすべて無効にする", () => {
  assert.deepEqual(extractResponseAnchorTargets(">>1-4000 >>5"), []);
  assert.deepEqual(extractResponseAnchorTargets(">>5 コメント\n>>4000-1"), []);
  assert.deepEqual(
    extractResponseAnchorTargets(">>1-5\n>>6,7、8 >>9 >>10 >>1"),
    Array.from({ length: 10 }, (_, i) => i + 1),
  );
  assert.deepEqual(extractResponseAnchorTargets(">>1-5\n>>6,7、8 >>9 >>10 >>11"), []);
  assert.deepEqual(parseResponseAnchorTargets(">>1,2,3,4,5,6", 5), []);
  assert.deepEqual(parseResponseAnchorTargets(">>5-1,2", 5), [5, 4, 3, 2, 1]);
  assert.deepEqual(extractResponseAnchorTargets(">>1-100000000 >>5", 5), []);
  assert.equal(extractResponseAnchorTargets(">>1-4000 >>5", 0).length, 4000);
  assert.deepEqual(extractResponseAnchorTargets(">>1-5 >>6", 6), [1, 2, 3, 4, 5, 6]);
});

test("安価の途中打ち切りや単独番号の直後も次の本文は先頭から解析する", () => {
  for (const text of [">>1-4000 >>5", ">>15", ">>0", ">>9999999999999999999", ">>9,10,11,12,13,14"]) {
    extractResponseAnchorTargets(text, 5);
    assert.deepEqual(extractResponseAnchorTargets(">>1, 2、3～5 >>2"), [1, 2, 3, 4, 5]);
  }
});

test("カンマで並べた2件の安価も重複除去・件数制限・範囲展開を維持する", () => {
  assert.deepEqual(extractResponseAnchorTargets("本文 >>03, 3", 1), [3]);
  assert.deepEqual(extractResponseAnchorTargets(">>5,7", 1), []);
  assert.deepEqual(extractResponseAnchorTargets(">>5,7", 0), [5, 7]);
  assert.deepEqual(extractResponseAnchorTargets(">>1-3,7"), [1, 2, 3, 7]);
  assert.deepEqual(extractResponseAnchorTargets(">>1,7-9"), [1, 7, 8, 9]);
  assert.deepEqual(extractResponseAnchorTargets(">>1,7 >>2"), [1, 7, 2]);
});

test("単純な安価の抽出は後続の範囲・別安価・件数上限を無視しない", () => {
  assert.deepEqual(extractResponseAnchorTargets("前 >>0012 \t、 12 本文", 1), [12]);
  assert.deepEqual(extractResponseAnchorTargets("前 >>0012 \t、 13 本文", 1), []);
  assert.deepEqual(extractResponseAnchorTargets(">>2, 3 \t〜 5"), [2, 3, 4, 5]);
  assert.deepEqual(extractResponseAnchorTargets(">>1,2,3 >>4", 3), []);
  assert.deepEqual(extractResponseAnchorTargets(">>>3,4 本文 >>8"), [3, 4, 8]);
  assert.deepEqual(extractResponseAnchorTargets(">>9007199254740992,2"), [2]);
});

test("返信先の再解析は番号直後の区切りと別の安価に限定する", () => {
  assert.equal(mayHaveMultipleAnchorTargets(">>123 本文、画像 https://example.com/a-b.jpg"), false);
  for (const body of [">>1,2", ">>1　>>2", ">>1\t〜3", ">>>1-3", ">>不明 >>1、3"]) {
    assert.equal(mayHaveMultipleAnchorTargets(body), true, body);
  }
});

test("返信が1件だけの逆引きは配列を持たず、分岐したら元の順序で並べる", () => {
  const indexes = new Set([1, 2, 3, 4]);
  const sources = new Map();
  indexResponseAnchors(2, [1], indexes, sources);
  assert.equal(sources.get(1), 2);
  indexResponseAnchors(3, [1], indexes, sources);
  indexResponseAnchors(4, [1], indexes, sources);
  assert.deepEqual(sources.get(1), [2, 3, 4]);
});
