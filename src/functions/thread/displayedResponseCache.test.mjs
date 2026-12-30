import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";
import { createDisplayedResponseLookup } from "./displayedResponseCache.ts";

const { createResponseTree } = loadProjectModule(new URL("./createResponseTree.ts", import.meta.url));
const row = (index, anchorTargets = []) => ({ index, hash: `row-${index}`, anchorTargets, body: "本文" });
const tree = (items, previous) =>
  createResponseTree(items, undefined, undefined, previous && createDisplayedResponseLookup(previous));

test("初回の連番は必要な位置だけを読み、同一内容の行を引き継ぐ", () => {
  const previous = tree(Array.from({ length: 4000 }, (_, i) => row(i + 1)));
  let scans = 0;
  const lookup = createDisplayedResponseLookup(
    new Proxy(previous, {
      get(target, key) {
        if (key === Symbol.iterator) scans++;
        return target[key];
      },
    }),
  );
  assert.equal(lookup(4000), previous[3999]);
  assert.equal(lookup(30), previous[29]);
  assert.equal(scans, 0);
  const next = tree([row(1), row(2)], previous);
  assert.equal(next[0], previous[0]);
  assert.equal(next[1], previous[1]);
});

test("並べ替えや欠番のある検索結果でもレス番号と形状が合う行だけを再利用する", () => {
  const source = [row(1), row(2), row(3, [1]), row(4, [3])];
  const normal = tree(source);
  assert.deepEqual(
    Array.from(normal, (x) => x.index),
    [1, 3, 4, 2],
  );
  const matched = tree([source[0], source[2], source[3]], normal);
  assert.equal(matched[1], normal[1]);
  assert.equal(matched[2], normal[2]);
  const filtered = tree(source.slice(2), matched);
  assert.notEqual(filtered[0], matched[1]);
  assert.equal(filtered[0].treeParent, null);
  assert.equal(filtered[1].treeDepth, 1);
  assert.equal(normal[2].treeDepth, 2);
  assert.equal(tree(source, normal)[3], normal[3]);
});

test("同じハッシュでも番号、親、字下げ、深さが異なる行は再利用しない", () => {
  const source = [row(1), row(2), row(3, [2])];
  const before = tree(source);
  for (const change of [
    { index: 7 },
    { treeParent: 1 },
    { treeDepth: 4 },
    { treeIndentLevel: 2 },
    { hash: "changed" },
  ]) {
    const different = { ...before[2], ...change };
    assert.notEqual(tree(source, [different])[2], different);
  }
});

test("返信の追記時は元の配列に手を加えず既存行を引き継ぐ", () => {
  const source = [row(1), row(2, [1])];
  const before = tree(source);
  const next = tree([...source, row(3, [2])], before);
  assert.equal(before.length, 2);
  assert.equal(next[0], before[0]);
  assert.equal(next[1], before[1]);
  assert.equal(next[2].treeParent, 2);
});
