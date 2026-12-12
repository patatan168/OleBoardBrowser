/** 高さモデルの再構築時に引き継ぐ実測値、既読線、重複キーの動作を確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../../scripts/helpers/loadProjectModule.mjs";

const { HeightIndex, clearThreadVirtualizedHeightCaches, rememberMeasuredHeight } = loadProjectModule(
  new URL("./threadVirtualizedHeightIndex.ts", import.meta.url),
);

/** 行のキーと推定値を指定して、高さモデルの引き継ぎを検証する。 */
function createHeightIndex(items, previous, anchor) {
  return new HeightIndex(
    items,
    (item) => item.cacheKey,
    (item) => item.estimate,
    (item) => item.key,
    previous,
    undefined,
    (item) => item.fixed ?? 0,
    anchor,
  );
}

test("既読線が移動しても表示中の実測高を固定部分だけ補正し、未観測の行は推定高を保つ", () => {
  clearThreadVirtualizedHeightCaches();
  const original = [
    { key: "1", cacheKey: "1:marker", fixed: 12, estimate: 55 },
    { key: "2", cacheKey: "2:normal", estimate: 70 },
  ];
  const previous = createHeightIndex(original);
  previous.update(0, 60);
  rememberMeasuredHeight("1:normal", 500);
  rememberMeasuredHeight("2:normal", 100);
  const next = createHeightIndex(
    [
      { ...original[0], cacheKey: "1:normal", fixed: 0 },
      original[1],
      { key: "3", cacheKey: "3:marker", fixed: 12, estimate: 64 },
    ],
    previous,
    "1",
  );

  assert.deepEqual(Array.from(next.heights), [48, 70, 64]);
  assert.equal(next.fixedHeightAdjustmentChangedFromPrevious, true);
  assert.equal(next.isRangeLayoutObserved(0, 0), true);
  assert.equal(next.isRangeMeasured(1, 1), false);
  assert.equal(next.getStableHeight(1), 70);
  assert.equal(next.offsetForIndex(2), 118);
  assert.equal(next.indexAtOffset(118), 2);
  assert.deepEqual(Array.from(previous.heights), [60, 70]);
});

test("位置が同じキーでも、重複する行は従来どおり最後の行の高さを引き継ぐ", () => {
  clearThreadVirtualizedHeightCaches();
  const original = [
    { key: "same", cacheKey: "same", estimate: 28 },
    { key: "same", cacheKey: "same", estimate: 28 },
  ];
  const previous = createHeightIndex(original);
  previous.update(0, 40);
  previous.update(1, 90);
  const next = createHeightIndex([original[0]], previous);
  assert.equal(next.totalHeight, 90);
  assert.equal(next.isRangeLayoutObserved(0, 0), true);
  assert.equal(next.indexForItemKey("same"), 0);
});
