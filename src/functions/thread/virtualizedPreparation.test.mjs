/** 要求窓に余裕がある場合も、実配置不足・反転・端点から補充を判断する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";

const { findContiguousLaidOutRange, needsVirtualizedPreparation } = loadTypeScriptModule(
  new URL("./virtualizedPreparation.ts", import.meta.url),
);

test("配置の穴を越えて先読み済みと扱わず、可視帯の不足を検出する", () => {
  const indices = new Set([1, 2, 3, 5, 6]);
  assert.deepEqual(JSON.parse(JSON.stringify(findContiguousLaidOutRange(indices, { start: 2, end: 3 }, 10))), {
    start: 1,
    end: 3,
  });
  assert.equal(findContiguousLaidOutRange(indices, { start: 2, end: 5 }, 10), null);
  assert.equal(findContiguousLaidOutRange(indices, { start: 0, end: -1 }, 0), null);
});

test("実配置帯の前方余裕が不足した時だけ補充し、反転とリスト端を扱う", () => {
  const input = {
    laidOutRange: { start: 10, end: 30 },
    direction: 1,
    logicalOffset: 1500,
    viewportHeight: 800,
    minimumReserve: 800,
    itemCount: 100,
    getItemStartOffset: (index) => index * 100,
    getItemEndOffset: (index) => (index + 1) * 100,
  };
  assert.equal(needsVirtualizedPreparation(input), false);
  assert.equal(needsVirtualizedPreparation({ ...input, logicalOffset: 1600 }), true);
  assert.equal(needsVirtualizedPreparation({ ...input, laidOutRange: null }), true);
  assert.equal(needsVirtualizedPreparation({ ...input, direction: -1 }), true);
  assert.equal(needsVirtualizedPreparation({ ...input, direction: -1, laidOutRange: { start: 0, end: 30 } }), false);
  assert.equal(
    needsVirtualizedPreparation({ ...input, laidOutRange: { start: 10, end: 99 }, logicalOffset: 9400 }),
    false,
  );
  assert.equal(needsVirtualizedPreparation({ ...input, itemCount: 0 }), false);
});

test("方向を変える前も反対側の配置を補充し、端で存在しないレスは要求しない", () => {
  const input = {
    laidOutRange: { start: 10, end: 31 },
    direction: 1,
    logicalOffset: 1500,
    viewportHeight: 800,
    minimumReserve: 800,
    minimumOppositeReserve: 800,
    itemCount: 100,
    getItemStartOffset: (index) => index * 100,
    getItemEndOffset: (index) => (index + 1) * 100,
  };
  assert.equal(needsVirtualizedPreparation(input), true);
  assert.equal(needsVirtualizedPreparation({ ...input, direction: 0 }), true);
  assert.equal(needsVirtualizedPreparation({ ...input, laidOutRange: { start: 7, end: 31 } }), false);
  assert.equal(
    needsVirtualizedPreparation({ ...input, laidOutRange: { start: 0, end: 31 }, logicalOffset: 300 }),
    false,
  );
});
