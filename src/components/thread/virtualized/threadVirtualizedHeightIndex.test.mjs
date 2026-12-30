/** 高さモデルの再構築時に引き継ぐ実測値、既読線、重複キーの動作を確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../../scripts/helpers/loadProjectModule.mjs";

const { HeightIndex, clearThreadVirtualizedHeightCaches, rememberMeasuredHeight, createPreparedHeightReader } =
  loadProjectModule(new URL("./threadVirtualizedHeightIndex.ts", import.meta.url));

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

test("一定の推定高は共有キャッシュを占有せず、実測高だけを再利用する", () => {
  clearThreadVirtualizedHeightCaches();
  const create = (estimate) =>
    new HeightIndex(
      ["a", "b"],
      (key) => key,
      estimate,
      (key) => key,
    );
  assert.deepEqual(Array.from(create(120).heights), [120, 120]);
  rememberMeasuredHeight("a", 95);
  assert.deepEqual(Array.from(create(145).heights), [95, 145]);
  assert.deepEqual(Array.from(create(() => 175).heights), [95, 175]);
  assert.deepEqual(Array.from(create(140).heights), [95, 140]);
});

test("共通推定高から始めるツリーも既存の実測高を優先し、未計測行だけ補正する", () => {
  clearThreadVirtualizedHeightCaches();
  rememberMeasuredHeight("b", 80);
  const index = new HeightIndex(
    ["a", "b", "c"],
    (key) => key,
    120,
    (key) => key,
  );
  assert.deepEqual(Array.from(index.heights), [120, 80, 120]);
  assert.equal(index.indexForItemKey("b"), 1);
  assert.equal(index.isRangeMeasured(1, 1), true);
  assert.equal(index.isRangeLayoutObserved(1, 1), false);
  assert.equal(index.getStableHeight(1), 80);
  assert.equal(index.updateEstimate(1, 300), 0);
  assert.equal(index.updateEstimate(0, 220), 100);
  assert.equal(index.offsetForIndex(2), 300);
  assert.equal(index.indexAtOffset(300), 2);
  assert.equal(index.totalHeight, 420);
  clearThreadVirtualizedHeightCaches();
});

test("推定と実測の更新後も総高さと座標の境界が一致する", () => {
  clearThreadVirtualizedHeightCaches();
  for (const length of [0, 1, 2, 3, 16, 17, 31, 32, 33, 4000]) {
    const items = Array.from({ length }, (_, i) => ({ key: String(i), cacheKey: String(i), estimate: 10 }));
    const model = createHeightIndex(items);
    assert.equal(model.totalHeight, length * 10);
    if (!length) {
      assert.equal(model.indexAtOffset(0), -1);
      continue;
    }
    const middle = Math.floor(length / 2);
    model.updateEstimate(middle, 11.25);
    assert.equal(model.totalHeight, length * 10 + 1.25);
    model.update(middle, 9.5);
    assert.equal(model.totalHeight, length * 10 - 0.5);
    assert.equal(model.updateEstimate(middle, 50), 0);
    assert.equal(model.indexAtOffset(-100), 0);
    assert.equal(model.indexAtOffset(Infinity), length - 1);
    for (let i = 1; i < length; i++) {
      const edge = i * 10 - (i > middle ? 0.5 : 0);
      assert.equal(model.indexAtOffset(edge), i);
      assert.equal(model.indexAtOffset(edge - 0.25), i - 1);
    }
  }
});

test("連番から欠番や重複を含む並びに切り替えても、キーの文字列を厳密に照合する", () => {
  const rows = ["1", "2", "3"].map((key) => ({ key, cacheKey: `idx-${key}`, estimate: 40 }));
  const first = createHeightIndex(rows);
  assert.equal(first.indexForItemKey("3"), 2);
  for (const key of ["0", "01", "1.0", "1e0", "4", "-1"]) assert.equal(first.indexForItemKey(key), -1);
  first.update(1, 82);
  const second = createHeightIndex([rows[0], rows[2], rows[1]], first);
  assert.equal(second.indexForItemKey("1"), 0);
  assert.equal(second.indexForItemKey("2"), 2);
  assert.equal(second.heights[2], 82);
  const dup = createHeightIndex([rows[0], rows[1], rows[0]], second);
  assert.equal(dup.indexForItemKey("1"), 2);
  assert.equal(createHeightIndex(rows, dup).indexForItemKey("2"), 1);
});

test("不完全な初期高さキーは元の配列を書き換えずに補う", () => {
  const keys = Object.freeze(["a", undefined, "c"]);
  const model = new HeightIndex([1, 2, 3], String, 10, String, undefined, { cacheKeys: keys });
  assert.deepEqual(
    [0, 1, 2].map((i) => model.getCacheKey(i)),
    ["a", "2", "c"],
  );
  assert.equal(keys[1], undefined);
});

test("補正なしと数値をバイト境界でも区別し、別モデルでは再計算する", () => {
  const items = Array.from({ length: 4000 }, (_, i) => i);
  let calls = 0;
  const prepare = (item, i) => {
    calls++;
    assert.equal(item, i);
    return i === 8 ? 0 : i === 31 ? 125 : undefined;
  };
  const read = createPreparedHeightReader(items, prepare);
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < items.length; i++) assert.equal(read(i), i === 8 ? 0 : i === 31 ? 125 : undefined);
  }
  assert.equal(read(-1), undefined);
  assert.equal(read(4000), undefined);
  assert.equal(calls, 4000);
  assert.equal(createPreparedHeightReader(items, prepare)(7), undefined);
  assert.equal(calls, 4001);
});

test("同一の高さキー列では索引を再利用し、新旧モデルの実測値と累積高は独立する", () => {
  clearThreadVirtualizedHeightCaches();
  const items = ["3", "1", "4"];
  const initial = { cacheKeys: ["third", "first", "fourth"] };
  let calls = 0;
  const key = (item) => {
    calls++;
    return item;
  };
  const create = (previous, fixed) => new HeightIndex(items, key, 30, key, previous, initial, fixed);
  const first = create();
  first.update(0, 55);
  assert.equal(first.totalHeight, 115);
  rememberMeasuredHeight("first", 45);
  const second = create(first);
  assert.equal(calls, 3);
  assert.equal(second.indexForItemKey("1"), 1);
  assert.equal(second.getStableHeight(1), 30);
  first.update(0, 70);
  second.update(2, 60);
  assert.equal(first.totalHeight, 130);
  assert.equal(second.totalHeight, 145);
  assert.equal(second.offsetForIndex(1), 55);
  assert.equal(first.getStableHeight(2), undefined);
  assert.equal(create(second, () => 12).fixedHeightAdjustmentChangedFromPrevious, true);
});
