import assert from "node:assert/strict";
import test from "node:test";
import {
  clearResponseLayoutCacheKeys,
  getOrCreateResponseLayoutCacheKey,
  getOrCreateResponseLayoutKeySequence,
  getResponseLayoutMarker,
  getSimpleResponseLayoutCacheKey,
  withResponseTreeLayout,
} from "./responseLayoutCacheKey.ts";

function sequenceInput(items) {
  return {
    items,
    contextKey: "width-400",
    asciiArtOverrides: new Map(),
    expandedLongResponses: new Set(),
    ngMatchesByIndex: new Map(),
    revealedNgIndexes: new Set(),
    readMarkerResponseNumber: 3000,
    readMarkerAfterResponseNumber: null,
    responseIdentityIndex: {
      idOccurrences: new Map(),
      secondaryIdOccurrences: new Map(),
      wacchoiOccurrences: new Map(),
    },
    responseReferenceCounts: new Map(),
  };
}

test("検索解除時は通常一覧4000件のキー算出を繰り返さない", () => {
  const input = sequenceInput(Array.from({ length: 4000 }, (_, index) => ({ index })));
  let calls = 0;
  const getKey = ({ index }) => {
    calls += 1;
    return String(index);
  };
  const beforeSearch = getOrCreateResponseLayoutKeySequence(null, input, getKey);
  const restored = getOrCreateResponseLayoutKeySequence(beforeSearch, { ...input }, getKey);
  assert.equal(restored, beforeSearch);
  assert.equal(calls, 4000);
});

test("レスが入れ替わった場合や表示設定の変更があればキーを再算出する", () => {
  const input = sequenceInput([{ index: 1 }]);
  const beforeSearch = getOrCreateResponseLayoutKeySequence(null, input, () => "old");
  for (const patch of [
    { items: [{ index: 1 }] },
    { ngMatchesByIndex: new Map([[1, { displayMode: "tap-to-reveal" }]]) },
    { contextKey: "width-600" },
    { asciiArtOverrides: new Map([["hash", true]]) },
    { expandedLongResponses: new Set(["hash"]) },
    { revealedNgIndexes: new Set([1]) },
  ]) {
    const restored = getOrCreateResponseLayoutKeySequence(beforeSearch, { ...input, ...patch }, () => "new");
    assert.notEqual(restored, beforeSearch);
    assert.deepEqual(restored.keys, ["new"]);
  }
  assert.deepEqual(beforeSearch.keys, ["old"]);
});

const item = {
  body: "本文",
  date: "2026/08/19 12:00:00.00",
  donguri: "",
  hash: "response-hash",
  id: "id",
  index: 4000,
  mail: "",
  name: "名無しさん",
  secondaryId: "",
  treeDepth: 0,
  treeParent: null,
  wacchoi: "",
};

const base = {
  contextKey: "context-hash",
  item,
  marker: "normal",
  ngHidden: false,
  referenceCount: 0,
};

test("高さに影響する条件が同じレスのレイアウトキーだけを共有する", () => {
  const key = getOrCreateResponseLayoutCacheKey(base);

  assert.equal(getOrCreateResponseLayoutCacheKey({ ...base }), key);
  assert.notEqual(getOrCreateResponseLayoutCacheKey({ ...base, referenceCount: 1 }), key);
  assert.notEqual(getOrCreateResponseLayoutCacheKey({ ...base, marker: "marker-before" }), key);
  assert.notEqual(getOrCreateResponseLayoutCacheKey({ ...base, expanded: true }), key);
  assert.notEqual(getOrCreateResponseLayoutCacheKey({ ...base, ngHidden: true }), key);
  assert.notEqual(getOrCreateResponseLayoutCacheKey({ ...base, asciiArtOverride: true }), key);
  assert.notEqual(
    getOrCreateResponseLayoutCacheKey({
      ...base,
      idOccurrence: { key: "2026/08/19\u0000id", ordinal: 2, total: 3 },
    }),
    key,
  );
});

test("ツリー属性のない通常レスは深さ0・親なしの高さキーを再利用する", () => {
  const key = getOrCreateResponseLayoutCacheKey(base);
  const { treeDepth: _treeDepth, treeParent: _treeParent, ...normalItem } = item;

  assert.equal(getOrCreateResponseLayoutCacheKey({ ...base, item: normalItem }), key);
});

test("バックグラウンド解放後も同じ条件から同じ配置キーを再生成できる", () => {
  const key = getOrCreateResponseLayoutCacheKey(base);

  clearResponseLayoutCacheKeys();

  assert.equal(getOrCreateResponseLayoutCacheKey(base), key);
});

test("同じ深さと返信先でも、字下げ段が変われば高さを再利用しない", () => {
  const reply = { ...item, treeDepth: 5, treeParent: 10, treeIndentLevel: 2 };
  const key = getOrCreateResponseLayoutCacheKey({ ...base, item: reply });
  assert.notEqual(getOrCreateResponseLayoutCacheKey({ ...base, item: { ...reply, treeIndentLevel: 3 } }), key);
});

test("末尾追加では返信数、同じIDの出現数、既読線が変わったレスだけを再算出する", () => {
  const items = Array.from({ length: 4000 }, (_, index) => ({ ...item, index: index + 1 }));
  const input = {
    ...sequenceInput(items),
    readMarkerResponseNumber: null,
    readMarkerAfterResponseNumber: 4000,
    responseReferenceCounts: new Map([[78, 1]]),
  };
  input.responseIdentityIndex.idOccurrences.set(50, { ordinal: 1, total: 1 });
  const extra = { ...item, index: 4001 };
  const updated = {
    ...input,
    items: [...items, extra],
    readMarkerResponseNumber: 4001,
    readMarkerAfterResponseNumber: null,
    responseReferenceCounts: new Map([[78, 2]]),
    responseIdentityIndex: {
      ...input.responseIdentityIndex,
      idOccurrences: new Map([
        [50, { ordinal: 1, total: 2 }],
        [4001, { ordinal: 2, total: 2 }],
      ]),
    },
  };
  const generate = (source, post) =>
    getOrCreateResponseLayoutCacheKey({
      ...base,
      item: post,
      contextKey: source.contextKey,
      referenceCount: source.responseReferenceCounts.get(post.index) ?? 0,
      marker: getResponseLayoutMarker(
        post.index,
        source.readMarkerResponseNumber,
        source.readMarkerAfterResponseNumber,
      ),
      idOccurrence: source.responseIdentityIndex.idOccurrences.get(post.index),
    });
  const before = getOrCreateResponseLayoutKeySequence(null, input, (post) => generate(input, post));
  const changed = [];
  const refreshed = getOrCreateResponseLayoutKeySequence(before, updated, (post) => {
    changed.push(post.index);
    return generate(updated, post);
  });
  assert.deepEqual(changed, [50, 78, 4000, 4001]);
  assert.deepEqual(
    refreshed.keys,
    updated.items.map((post) => generate(updated, post)),
  );
  assert.equal(
    getOrCreateResponseLayoutKeySequence(refreshed, { ...updated }, () => "unexpected"),
    refreshed,
  );
});

test("通常一覧から導出したキーも直接算出と一致し、ツリーの親・字下げ・再掲の違いを区別する", () => {
  const normal = getOrCreateResponseLayoutCacheKey(base);
  const child = { ...item, treeParent: 7, treeIndentLevel: 1 };
  const variants = [
    item,
    child,
    { ...child, treeParent: 8 },
    { ...child, treeIndentLevel: 2 },
    { ...child, treeRepost: { hash: "quote" } },
    { ...child, treeRepost: { hash: "other" } },
  ];
  const derived = variants.map((row) => withResponseTreeLayout(normal, row));
  assert.equal(derived[0], normal);
  assert.equal(new Set(derived).size, variants.length);
  assert.deepEqual(
    derived,
    variants.map((row) => getOrCreateResponseLayoutCacheKey({ ...base, item: row })),
  );
  assert.equal(getOrCreateResponseLayoutCacheKey(base), normal);
});

test("シンプル表示はヘッダー索引なしでキーを再利用し、本文の高さと既読線の違いを区別する", () => {
  const input = { ...sequenceInput([item]), responseIdentityIndex: null, responseReferenceCounts: null };
  const key = (patch) =>
    getSimpleResponseLayoutCacheKey({
      contextKey: input.contextKey,
      item,
      ngHidden: false,
      marker: "normal",
      ...patch,
    });
  const first = getOrCreateResponseLayoutKeySequence(null, input, () => key());
  assert.equal(
    getOrCreateResponseLayoutKeySequence(first, { ...input }, () => assert.fail()),
    first,
  );
  const variants = [
    {},
    { ngHidden: true },
    { expanded: true },
    { asciiArtOverride: false },
    { asciiArtOverride: true },
    { marker: "marker-before" },
    { marker: "marker-after" },
  ];
  assert.equal(new Set(variants.map(key)).size, variants.length);
  assert.match(key({ marker: "marker-after" }), /:marker-after$/u);
});
