import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

const { createResponseTree } = loadProjectModule(new URL("./createResponseTree.ts", import.meta.url));
const { arrangeTreeUpdates, nextTreeUpdate } = loadProjectModule(new URL("./treeUpdates.ts", import.meta.url));
const posts = [[], [1], [], [2], [1], [2, 1], [4], [], [8]].map((anchorTargets, i) => ({
  index: i + 1,
  anchorTargets,
}));
const tree = createResponseTree(posts);
const update = nextTreeUpdate([], 0, 2, 3, posts.length);
const first = arrangeTreeUpdates(tree, posts, update, posts);
const order = (items) => Array.from(items, (item) => item.index);
const quotes = (items) => Array.from(items, (item) => item.treeRepost?.index).filter(Boolean);

test("同じ更新の返信を直接の親ごとにまとめ、新着同士は引用を重ねず深さ順に表示する", () => {
  assert.deepEqual(order(first.items), [1, 2, 3, 4, 7, 6, 5, 8, 9]);
  assert.deepEqual(quotes(first.items), [2, 1]);
  assert.deepEqual(
    Array.from(first.items, (item) => item.treeDepth),
    [0, 1, 0, 1, 2, 1, 1, 0, 1],
  );
  assert.deepEqual(quotes(tree), []);
});

test("新着なしでも更新時に可視の枝全体を残し、画面外の枝だけ元の位置へ戻す", () => {
  const partial = nextTreeUpdate(first.branches, 4, 4, 9, 9);
  const kept = arrangeTreeUpdates(tree, posts, partial, posts);
  assert.deepEqual(order(kept.items), [1, 2, 5, 3, 8, 9, 4, 7, 6]);
  assert.deepEqual(quotes(kept.items), [2]);
  const cleared = nextTreeUpdate(kept.branches, 0, 5, 9, 9);
  assert.equal(arrangeTreeUpdates(tree, posts, cleared, posts).items, tree);
});

test("別の更新で同じ親に届いた返信は可視の枝と別に末尾へ追加する", () => {
  const more = [...posts, { index: 10, anchorTargets: [2] }];
  const next = nextTreeUpdate(first.branches, 4, 4, 9, 10);
  const shown = arrangeTreeUpdates(createResponseTree(more), more, next, more);
  assert.deepEqual(quotes(shown.items), [2, 2]);
  assert.deepEqual(order(shown.items).slice(-4), [4, 7, 6, 10]);
});

test("NGで隠れた親の本文を引用せず、非表示の返信は新着の枝にも含めない", () => {
  const filtered = posts.filter((item) => item.index !== 5);
  const shown = arrangeTreeUpdates(
    createResponseTree(filtered),
    posts,
    update,
    filtered.filter((item) => item.index !== 2),
  );
  assert.deepEqual(quotes(shown.items), []);
  assert.equal(order(shown.items).includes(5), false);
});

test("初回読込やレス数減少時、更新結果が未反映の間は既存の並びを使う", () => {
  assert.equal(nextTreeUpdate([], 0, 1, 0, 9), null);
  assert.equal(nextTreeUpdate(first.branches, 0, 8, 9, 8), null);
  assert.equal(arrangeTreeUpdates(tree, posts, nextTreeUpdate([], 0, 2, 9, 10), posts).items, tree);
});

test("すでに返信がある親でも既存の子と孫は元の位置に残し、新着だけを末尾に並べる", () => {
  const previous = [{ index: 1 }, { index: 2, anchorTargets: [1] }, { index: 3, anchorTargets: [2] }, { index: 4 }];
  const more = [...previous, { index: 5, anchorTargets: [1] }, { index: 6, anchorTargets: [1] }];
  const next = nextTreeUpdate([], 0, 3, 4, 6);
  const shown = arrangeTreeUpdates(createResponseTree(more), more, next, more);
  assert.deepEqual(order(shown.items.slice(0, 4)), order(createResponseTree(previous)));
  assert.deepEqual(order(shown.items.slice(4)), [5, 6]);
  assert.deepEqual(quotes(shown.items), [1]);
  assert.equal(shown.items[4].treeRepost.index, 1);
});

test("字下げ上限より深い親でも引用元は常に0段で、本文の安価と元の階層を保つ", () => {
  const deep = Array.from({ length: 14 }, (_, i) => ({
    index: i + 1,
    body: i ? `>>${i} 返信` : "最初のレス",
    anchorTargets: i ? [i] : [],
  }));
  deep.push({ index: 15, body: ">>12 別の返信", anchorTargets: [12] });
  const canonical = createResponseTree(deep);
  const shown = arrangeTreeUpdates(canonical, deep, nextTreeUpdate([], 0, 1, 12, 15), deep);
  const original = shown.items[11];
  assert.deepEqual([original.treeParent, original.treeDepth, original.treeIndentLevel], [11, 11, 10]);
  const quote = shown.items[12].treeRepost;
  assert.deepEqual([quote.index, quote.treeParent, quote.treeDepth, quote.treeIndentLevel], [12, null, 0, 0]);
  assert.equal(quote.body, ">>11 返信");
  assert.deepEqual(quote.anchorTargets, [11]);
  assert.deepEqual(quotes(shown.items), [12]);
  assert.deepEqual(
    Array.from(shown.items.slice(12), (item) => [item.index, item.treeDepth, item.treeIndentLevel]),
    [
      [13, 1, 1],
      [14, 2, 2],
      [15, 1, 1],
    ],
  );
  const cleared = nextTreeUpdate(shown.branches, 0, 2, 15, 15);
  assert.equal(arrangeTreeUpdates(canonical, deep, cleared, deep).items, canonical);
});

test("末尾待機の更新で新着も整理対象もなければ表示状態を再利用する", () => {
  assert.equal(nextTreeUpdate(first.branches, 3, 8, 9, 9, update), update);
  assert.notEqual(nextTreeUpdate(first.branches, 4, 4, 9, 9, update), update);
  assert.notEqual(nextTreeUpdate(first.branches, 3, 8, 9, 10, update), update);
  assert.equal(nextTreeUpdate(first.branches, 0, 2, 9, 9, update), null);
  assert.equal(
    first.items[7],
    tree.find((item) => item.index === 8),
  );
});

test("新着だけで10段を超える枝も親と深さを保ち、次の更新まで10段目に並べる", () => {
  const chain = Array.from({ length: 15 }, (_, i) => ({ index: i + 1, anchorTargets: i ? [i] : [] }));
  const canonical = createResponseTree(chain);
  const shown = arrangeTreeUpdates(canonical, chain, nextTreeUpdate([], 0, 1, 2, 15), chain);
  assert.equal(shown.items.length, 15);
  assert.equal(shown.items[2].treeRepost.treeIndentLevel, 0);
  for (let i = 2; i < chain.length; i++) {
    const item = shown.items[i];
    assert.equal(item.treeDepth, i - 1);
    assert.equal(item.treeIndentLevel, Math.min(i - 1, 10));
    assert.equal(item.treeParent, i);
  }
});

test("欠番やNGで位置がずれても引用元と新着はレス番号で照合する", () => {
  const posts = [
    { index: 1 },
    { index: 3, body: "親" },
    { index: 5, body: "別の親" },
    { index: 7, anchorTargets: [3] },
    { index: 8, anchorTargets: [5] },
    { index: 11, anchorTargets: [7] },
  ];
  const visible = posts.filter((item) => item.index !== 5);
  const update = nextTreeUpdate([], 0, 2, 3, 6);
  const result = arrangeTreeUpdates(createResponseTree(posts), posts, update, visible);
  assert.deepEqual(order(result.items), [1, 3, 5, 7, 11, 8]);
  assert.deepEqual(quotes(result.items), [3]);
  assert.equal(result.items[3].treeRepost.body, "親");
  assert.equal(result.items[4].treeParent, 7);
});

test("未来の親が同じ更新または次の更新で届いたら一つの枝にまとめる", () => {
  const rows = [[], [3], [1]].map((anchorTargets, i) => ({ index: i + 1, anchorTargets }));
  const previous = rows.slice(0, 2);
  const shown = arrangeTreeUpdates(createResponseTree(previous), previous, nextTreeUpdate([], 0, 0, 1, 2), previous);
  for (const next of [nextTreeUpdate([], 0, 0, 1, 3), nextTreeUpdate(shown.branches, 1, 1, 2, 3)]) {
    const result = arrangeTreeUpdates(createResponseTree(rows), rows, next, rows);
    assert.deepEqual(order(result.items), [1, 3, 2]);
    assert.deepEqual(quotes(result.items), [1]);
    assert.deepEqual(
      Array.from(result.items, (row) => row.treeDepth),
      [0, 1, 2],
    );
    assert.equal(result.branches.length, 1);
  }
});
