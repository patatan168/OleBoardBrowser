/** 検索・安価・返信ツリーを本番モジュールの連結で実行する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "./helpers/loadProjectModule.mjs";

const { applyAnchorTargetLimit, enrichParsedDatMetadataInBatches, parseDat } = loadProjectModule(
  new URL("../src/functions/dat/parseDat.ts", import.meta.url),
);
const { createResponseTree, createResponseContextTrees, createResponseAnchorModel } = loadProjectModule(
  new URL("../src/functions/thread/createResponseTree.ts", import.meta.url),
);
const { createSearchQueryMatcher } = loadProjectModule(
  new URL("../src/functions/common/searchQuery.ts", import.meta.url),
);
test("DATから解析した安価で親子順を組み、検索しても元のレス番号を保持する", async () => {
  const bodies = ["検証の起点", "&gt;&gt;1 返信赤", "独立した本文", "&gt;&gt;2,1 返信青", "&gt;&gt;99 不在参照"];
  const posts = await parseDat(bodies.map((body) => `検証名<><>2026/01/01<>${body}<>題`).join("\n"));
  const tree = createResponseTree(posts);
  assert.deepEqual(
    Array.from(tree, (p) => p.index),
    [1, 2, 4, 3, 5],
  );
  assert.deepEqual(
    Array.from(tree, (p) => p.treeDepth),
    [0, 1, 2, 0, 0],
  );
  const search = createSearchQueryMatcher("返信 青", false);
  assert.deepEqual(
    Array.from(
      tree.filter((p) => search(p.body)),
      (p) => p.index,
    ),
    [4],
  );
  assert.deepEqual(
    Array.from(posts, (p) => p.index),
    [1, 2, 3, 4, 5],
  );
  assert.equal(createResponseAnchorModel(posts).responseReferenceCounts.get(1), 2);
  const context = createResponseContextTrees(posts, [2, 4]);
  assert.deepEqual(
    Array.from(context, (p) => p.index),
    [1, 2, 4],
  );
});
test("被参照数だけ重複・未来・自己安価を除き、操作用の安価順と不在番号の除外を維持する", () => {
  const allExistingTargets = [1, 1, 3, 4];
  const { responseAnchorTargetIndexes, responseReferenceCounts } = createResponseAnchorModel([
    { index: 1 },
    { index: 3, anchorTargets: allExistingTargets },
    { index: 4, anchorTargets: [9, 3, 2, 1] },
    { index: 5, anchorTargets: [6] },
  ]);
  assert.equal(responseAnchorTargetIndexes.get(3), allExistingTargets);
  assert.deepEqual(Array.from(responseAnchorTargetIndexes.get(4)), [3, 1]);
  assert.equal(responseAnchorTargetIndexes.has(5), false);
  assert.deepEqual(
    Array.from(responseReferenceCounts, (entry) => Array.from(entry)),
    [
      [1, 2],
      [3, 1],
    ],
  );
});
test("自分自身・不在の安価を親にせず、長い枝の実際の深さを保つ", async () => {
  const bodies = ["&gt;&gt;1,100", ...Array.from({ length: 12 }, (_, i) => `&gt;&gt;${i + 1} 返信`)];
  const posts = await parseDat(bodies.map((body) => `検証名<><>2026/01/01<>${body}<>題`).join("\n"));
  const tree = createResponseTree(posts);
  assert.equal(tree.length, 13);
  assert.equal(tree[0].treeParent, null);
  assert.equal(tree.at(-1).treeDepth, 12);
  assert.deepEqual(
    Array.from(tree, (row) => row.treeIndentLevel),
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 10, 10],
  );
  assert.equal(tree.at(-1).treeParent, 12);
});

test("旧DATの大量安価を件数とポップアップの両方から外し、直接返信だけを数える", async () => {
  const { getOrCreateThreadPresentationContentModels } = loadProjectModule(
    new URL("../src/functions/thread/threadPresentationContentModels.ts", import.meta.url),
  );
  const bodies = [
    "親",
    "&gt;&gt;1-4000 &gt;&gt;5",
    "&gt;&gt;1 直接返信",
    "&gt;&gt;3 孫返信",
    "独立",
    "&gt;&gt;1,2,3,4,5,6,7,8,9,10,11",
  ];
  const posts = await parseDat(bodies.map((body) => `検証名<><>2026/01/01<>${body}<>題`).join("\n"));
  posts[1].anchorTargets = Array.from({ length: 1000 }, (_, i) => i + 1);
  posts[5].anchorTargets = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  for (const [limit, count, tree] of [
    [10, 1, [1, 3, 4]],
    [11, 2, [1, 3, 4, 6]],
    [0, 3, [1, 2, 3, 4, 6]],
    [5, 1, [1, 3, 4]],
  ]) {
    const shown = applyAnchorTargetLimit(posts, limit);
    const models = getOrCreateThreadPresentationContentModels("test", shown, undefined, limit);
    assert.equal(models.responseReferenceCounts.get(1), count);
    assert.equal(models.responseAnchorTargetIndexes.has(2), limit === 0);
    assert.deepEqual(
      Array.from(createResponseContextTrees(shown, [1]), (row) => row.index).sort((a, b) => a - b),
      tree,
    );
  }
  assert.equal(posts[1].anchorTargets.length, 1000);
});

test("補完済みの安価を再利用し、上限の変更と旧キャッシュにだけ必要な再解析を行う", async () => {
  const posts = await parseDat("検証名<><>2026/01/01<>&gt;&gt;1-6 閲覧注意<>題");
  for (const limit of [6, 10, 20, 0]) assert.equal(applyAnchorTargetLimit(posts, limit), posts);
  const reduced = applyAnchorTargetLimit(posts, 5);
  assert.equal(reduced[0].anchorTargets, null);
  assert.equal(reduced[0].negativeWarningTargets.length, 0);
  assert.equal(posts[0].negativeWarningTargets.length, 6);
  const restored = applyAnchorTargetLimit(reduced, 10);
  assert.deepEqual(Array.from(restored[0].anchorTargets), [1, 2, 3, 4, 5, 6]);
  const old = [{ ...posts[0], anchorTargets: [1, 2] }];
  assert.equal(applyAnchorTargetLimit(old, 5)[0].anchorTargets, null);
});

test("安価の補完はバッチ間で中断に応じ、元のレスと解析済みの注意対象を壊さない", async () => {
  const raw = "名前<><>2026/01/01<>&gt;&gt;1,2 閲覧注意<>題\n".repeat(130);
  const posts = await parseDat(raw, 0, { includeExpensiveMetadata: false });
  let active = true;
  const stopped = await enrichParsedDatMetadataInBatches(
    posts,
    () => active,
    async () => {
      active = false;
    },
  );
  assert.equal(stopped, null);
  let turns = 0;
  const completed = await enrichParsedDatMetadataInBatches(
    posts,
    () => true,
    async () => {
      turns++;
    },
  );
  assert.equal(turns, 2);
  assert.ok(posts.every((post) => post.anchorTargets === undefined));
  assert.deepEqual(completed, await parseDat(raw));
  assert.equal(applyAnchorTargetLimit(completed, 10), completed);
});

test("再取得では同じ番号と本文の安価・注意対象だけを再利用し、新しい名前と変更本文を保つ", async () => {
  const lines = ["1,2", "2,3", "3,4"].map((ids) => `旧名<><>2026/01/01<>&gt;&gt;${ids} 閲覧注意<>題`).join("\n");
  const before = await parseDat(lines);
  const next = await parseDat(lines.replaceAll("旧名", "新名").replace("2,3", "7,8"), 0, {
    includeExpensiveMetadata: false,
  });
  next[2].index = 15;
  const restored = await enrichParsedDatMetadataInBatches(next, () => true, undefined, before);
  assert.equal(restored[0].name, "新名");
  assert.equal(restored[0].anchorTargets, before[0].anchorTargets);
  assert.equal(restored[0].negativeWarningTargets, before[0].negativeWarningTargets);
  assert.deepEqual(Array.from(restored[1].anchorTargets), [7, 8]);
  assert.notEqual(restored[2].anchorTargets, before[2].anchorTargets);
  assert.equal(restored[2].index, 15);
});
