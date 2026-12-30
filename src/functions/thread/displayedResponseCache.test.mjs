import assert from "node:assert/strict";
import test from "node:test";
import {
  getDisplayedResponseCacheKey,
  pruneDisplayedResponseCache,
  reuseAndPruneDisplayedResponses,
} from "./displayedResponseCache.ts";

const response = (hash, treeDepth = 0, treeParent = null) => ({ hash, treeDepth, treeParent });

test("同じ表示形状のレス参照を再利用する", () => {
  const cached = response("same");
  const cache = new Map([[getDisplayedResponseCacheKey(cached), cached]]);
  const result = reuseAndPruneDisplayedResponses([response("same")], cache);

  assert.equal(result[0], cached);
  assert.equal(cache.size, 1);
});

test("ツリー属性のない通常レスを深さ0・親なしとして同じキーにする", () => {
  assert.equal(getDisplayedResponseCacheKey({ hash: "same" }), getDisplayedResponseCacheKey(response("same")));
});

test("字下げや返信先が変わったレスは古い表示形状を再利用しない", () => {
  const original = { ...response("same", 5, 10), treeIndentLevel: 2 };
  const cache = new Map([[getDisplayedResponseCacheKey(original), original]]);
  const indented = { ...original, treeIndentLevel: 3 };
  const reparented = { ...indented, treeParent: 11 };

  assert.equal(reuseAndPruneDisplayedResponses([indented], cache)[0], indented);
  assert.equal(reuseAndPruneDisplayedResponses([reparented], cache)[0], reparented);
});

test("通常一覧を保持しながら現在の検索結果だけをキャッシュする", () => {
  const normalItems = [response("one"), response("two")];
  const oldSearchItem = response("old", 1, 1);
  const cache = new Map([...normalItems, oldSearchItem].map((item) => [getDisplayedResponseCacheKey(item), item]));
  const currentSearchItem = response("current", 2, 2);

  reuseAndPruneDisplayedResponses([currentSearchItem], cache, normalItems);

  assert.deepEqual(
    [...cache.keys()].sort(),
    [getDisplayedResponseCacheKey(currentSearchItem), ...normalItems.map(getDisplayedResponseCacheKey)].sort(),
  );
  assert.equal(cache.has(getDisplayedResponseCacheKey(oldSearchItem)), false);
});

test("検索解除時に通常一覧以外の形状をすべて破棄する", () => {
  const normalItem = response("same");
  const treeItem = response("same", 1, 10);
  const cache = new Map([normalItem, treeItem].map((item) => [getDisplayedResponseCacheKey(item), item]));

  pruneDisplayedResponseCache(cache, [normalItem]);

  assert.deepEqual([...cache.values()], [normalItem]);
});

test("検索条件を繰り返しても通常一覧と現在表示件数を超えて増えない", () => {
  const normalItems = Array.from({ length: 1_000 }, (_, index) => response(`normal-${index}`));
  const cache = new Map(normalItems.map((item) => [getDisplayedResponseCacheKey(item), item]));

  for (let searchIndex = 0; searchIndex < 500; searchIndex += 1) {
    const currentItems = Array.from({ length: 20 }, (_, index) =>
      response(`search-${searchIndex}-${index}`, 1, searchIndex + 1),
    );
    reuseAndPruneDisplayedResponses(currentItems, cache, normalItems);
    assert.equal(cache.size, normalItems.length + currentItems.length);
  }
});

test("初回ツリーは配列を共有し、参照の差し替え時は元の配列を変更しない", () => {
  const cache = new Map();
  const rows = [response("one"), response("two")];
  assert.equal(reuseAndPruneDisplayedResponses(rows, cache), rows);
  const next = rows.map((row) => ({ ...row }));
  const result = reuseAndPruneDisplayedResponses(next, cache);
  assert.notEqual(result, next);
  assert.equal(result[0], rows[0]);
  assert.notEqual(next[0], rows[0]);
});
