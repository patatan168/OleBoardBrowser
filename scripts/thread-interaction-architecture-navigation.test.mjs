/** 検索・安価・返信ツリーを本番モジュールの連結で実行する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "./helpers/loadProjectModule.mjs";

const { parseDat } = loadProjectModule(new URL("../src/functions/dat/parseDat.ts", import.meta.url));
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
test("自分自身・未来・不在の安価を親にせず、長い枝の実際の深さを保つ", async () => {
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
