/** 線分統合で元の端点と描画スタイルを失わず、離れた区間を結ばないことを検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  createActivityGraphPaths,
  createReferenceOutlinePath,
  groupReferenceGraphPaths,
  mergeOpaqueReferenceBars,
} from "./activityGraphPaths.ts";

const styles = {
  low: { color: "gold", opacity: 0.5, width: 1 },
  medium: { color: "gold", opacity: 0.8, width: 1 },
  high: { color: "red", opacity: 1, width: 1.5 },
  veryHigh: { color: "red", opacity: 1, width: 2 },
};

test("48区間の一定の勢いは途中の頂点を省いて縦線1本で描く", () => {
  const bins = Array.from({ length: 48 }, () => ({ intensity: 0.5 }));
  assert.deepEqual(createActivityGraphPaths(bins, 24, 208, "left", styles), [
    { ...styles.medium, key: "medium", d: "M12 4V204" },
  ]);
  assert.deepEqual(createActivityGraphPaths([], 24, 208, "left", styles), []);
});

test("強度帯ごとに初出順でまとめ、縦線の末端と色の境目の座標を維持する", () => {
  const bins = [0, 0, 0, 0.46, 0.62, 0.82, 0, 0, 0].map((intensity) => ({ intensity }));
  assert.deepEqual(createActivityGraphPaths(bins, 108, 88, "left", styles), [
    { ...styles.low, key: "low", d: "M4 4V24M4 64V84" },
    { ...styles.medium, key: "medium", d: "M4 24L50 34" },
    { ...styles.high, key: "high", d: "M50 34L66 44" },
    { ...styles.veryHigh, key: "veryHigh", d: "M66 44L86 54L4 64" },
  ]);
});

test("離れた安価バーを色・太さ・透明度ごとにまとめる", () => {
  const base = { x1: 4, x2: 20, color: "red", opacity: 0.8, width: 2 };
  const paths = groupReferenceGraphPaths([
    { ...base, y: 5, responseNumber: 1 },
    { ...base, y: 10, responseNumber: 2, color: "blue" },
    { ...base, y: 15, responseNumber: 3 },
    { ...base, y: 20, responseNumber: 4, opacity: 1 },
    { ...base, y: 25, responseNumber: 5, width: 3 },
  ]);
  assert.deepEqual(
    paths.map(({ responseNumber, d }) => [responseNumber, d]),
    [
      [1, "M4 5H20M4 15H20"],
      [2, "M4 10H20"],
      [4, "M4 20H20"],
      [5, "M4 25H20"],
    ],
  );
});

test("重なる安価バーは別々に描いて元の重ね順を保つ", () => {
  const base = { x1: 36, x2: 20, color: "red", opacity: 0.8, width: 2 };
  const paths = groupReferenceGraphPaths([
    { ...base, y: 5, responseNumber: 1 },
    { ...base, y: 6, responseNumber: 2, color: "blue" },
    { ...base, y: 7, responseNumber: 3 },
    { ...base, y: 16, responseNumber: 4 },
  ]);
  assert.deepEqual(
    paths.map(({ responseNumber, d }) => [responseNumber, d]),
    [
      [1, "M36 5H20"],
      [2, "M36 6H20"],
      [3, "M36 7H20M36 16H20"],
    ],
  );
});

test("密集した同色の不透明な人気安価だけを外形を変えずに結合し、縁も1つにする", () => {
  const bars = Array.from({ length: 2400 }, (_, i) => ({
    x1: 36,
    x2: 11.36,
    width: 2.6,
    color: "red",
    opacity: 1,
    y: 12 + i * 0.3,
    responseNumber: i + 1,
  }));
  const merged = mergeOpaqueReferenceBars(bars);
  assert.equal(merged.length, 1);
  const [bar] = merged;
  assert.ok(Math.abs(bar.y - bar.width / 2 - (bars[0].y - 1.3)) < 1e-6);
  assert.ok(Math.abs(bar.y + bar.width / 2 - (bars.at(-1).y + 1.3)) < 1e-6);
  assert.equal(groupReferenceGraphPaths(merged).length, 1);
  assert.equal(createReferenceOutlinePath(merged, 0.35).split("Z").length, 2);
  for (const change of [{ x2: 0 }, { color: "blue" }, { width: 2 }, { opacity: 0.85 }, { y: 2 }]) {
    const mixed = [bars[0], { ...bars[1], ...change }, bars[2]];
    assert.equal(mergeOpaqueReferenceBars(mixed), mixed);
  }
  const translucent = bars.map((bar) => ({ ...bar, opacity: 0.9 }));
  assert.equal(mergeOpaqueReferenceBars(translucent), translucent);
});

test("色や透明度が違う人気安価も、重なる同幅の縁だけをまとめて空白は残す", () => {
  const bar = { x1: 4, x2: 24, width: 2, color: "red", opacity: 0.75, y: 10, responseNumber: 1 };
  const bars = [
    bar,
    { ...bar, y: 12.5, color: "blue", responseNumber: 2 },
    { ...bar, y: 16, responseNumber: 3 },
    { ...bar, y: 16.5, x2: 20, responseNumber: 4 },
  ];
  assert.equal(
    createReferenceOutlinePath(bars, 0.5),
    "M3.5 8.5H24.5V14H3.5ZM3.5 14.5H24.5V17.5H3.5ZM3.5 15H20.5V18H3.5Z",
  );
  assert.equal(mergeOpaqueReferenceBars(bars), bars);
});
