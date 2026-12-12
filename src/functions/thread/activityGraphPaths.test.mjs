/** 線分統合で元の端点と描画スタイルを失わず、離れた区間を結ばないことを検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { groupActivityGraphPaths, groupReferenceGraphPaths } from "./activityGraphPaths.ts";

test("47線分を4スタイルへまとめても全線分の端点と太さを保存する", () => {
  const segments = Array.from({ length: 47 }, (_, i) => ({
    x1: i % 5,
    y1: i * 10,
    x2: (i + 1) % 5,
    y2: (i + 1) * 10,
    color: `color-${i % 4}`,
    opacity: 0.5 + (i % 4) / 10,
    width: 1 + (i % 4) / 4,
  }));
  const paths = groupActivityGraphPaths(segments);
  assert.equal(paths.length, 4);
  for (const path of paths) {
    const source = segments.filter((s) => s.color === path.color);
    assert.equal(path.d, source.map((s) => `M ${s.x1} ${s.y1} L ${s.x2} ${s.y2}`).join(" "));
    assert.equal(path.opacity, source[0].opacity);
    assert.equal(path.width, source[0].width);
  }
});

test("同じ色でも太さ・透明度が異なる線は統合せず、空入力も扱う", () => {
  assert.deepEqual(groupActivityGraphPaths([]), []);
  const base = { x1: 0, y1: 0, x2: 10, y2: 10, color: "red", opacity: 0.5, width: 1 };
  assert.equal(groupActivityGraphPaths([base, { ...base, opacity: 0.8 }, { ...base, width: 2 }]).length, 3);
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
