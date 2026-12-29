/** 更新中のマーカーの対応付けと、現在位置からの移動を検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { resolveThreadScrollbarMarkerMotion } from "./threadScrollbarMarkerMotion.ts";

const before = [
  { responseKey: "1:old", position: 0.2, y: 30 },
  { responseKey: "2:unchanged", position: 0.8, y: 110 },
];
const after = [
  { responseKey: "2:unchanged", position: 0.3, y: 50 },
  { responseKey: "1:new", position: 0.6, y: 85 },
];

test("更新で順序が変わっても同じレスだけを元の位置から移す", () => {
  assert.deepEqual(resolveThreadScrollbarMarkerMotion(before, null, 1, after, true), {
    origins: [110, 85],
    restart: true,
  });
  assert.deepEqual(resolveThreadScrollbarMarkerMotion(before, null, 1, after, false), {
    origins: null,
    restart: false,
  });
});

test("複数のマーカーが動く更新でも、直径未満の位置差は補間しない", () => {
  const next = [
    { ...before[0], position: 0.19, y: 28.5 },
    { ...before[1], position: 0.7, y: 100 },
  ];
  assert.deepEqual(resolveThreadScrollbarMarkerMotion(before, null, 1, next, true), {
    origins: [28.5, 110],
    restart: true,
  });
  assert.deepEqual(resolveThreadScrollbarMarkerMotion(before, null, 1, next.slice(0, 1), true), {
    origins: null,
    restart: false,
  });
});

test("途中結果でマーカーが増えても既存の移動を続け、連続更新では表示中の座標から移す", () => {
  const origins = [110, 85];
  const morePoints = [...after, { responseKey: "3:added", position: 0.7, y: 100 }];
  assert.deepEqual(resolveThreadScrollbarMarkerMotion(after, origins, 0.5, morePoints, true), {
    origins: [110, 85, 100],
    restart: false,
  });
  const subpixelChange = [{ ...after[0], y: 50.2 }, after[1]];
  const subpixel = resolveThreadScrollbarMarkerMotion(after, origins, 0.5, subpixelChange, false);
  assert.equal(subpixel.restart, false);
  assert.equal((subpixel.origins[0] + subpixelChange[0].y) / 2, 80);
  const shifted = [{ ...after[0], position: 0.15, y: 20 }, ...after.slice(1)];
  assert.deepEqual(resolveThreadScrollbarMarkerMotion(after, origins, 0.5, shifted, true), {
    origins: [80, 85],
    restart: true,
  });
  const newInset = [
    { ...after[0], y: 45 },
    { ...after[1], y: 82 },
  ];
  assert.deepEqual(resolveThreadScrollbarMarkerMotion(after, origins, 0.5, newInset, false), {
    origins: [115, 82],
    restart: false,
  });
  assert.deepEqual(resolveThreadScrollbarMarkerMotion(after, origins, 0.75, newInset, true), {
    origins: [125, 82],
    restart: false,
  });
});

test("末尾が増減しても3dp以上移動する既存点だけを補間し、途中の入れ替えではキー照合に戻る", () => {
  const point = (index, y) => ({ responseKey: String(index), position: y / 100, y });
  const old = [point(1, 10), point(2, 20), point(3, 30)];
  const shorter = [point(1, 12.99), point(2, 23)];
  assert.deepEqual(resolveThreadScrollbarMarkerMotion(old, null, 1, shorter, true), {
    origins: [12.99, 20],
    restart: true,
  });
  assert.deepEqual(resolveThreadScrollbarMarkerMotion(shorter, null, 1, old, true), {
    origins: [10, 23, 30],
    restart: true,
  });
  const reordered = [point(1, 20), point(3, 22), point(2, 40)];
  assert.deepEqual(resolveThreadScrollbarMarkerMotion(old, null, 1, reordered, true), {
    origins: [10, 30, 20],
    restart: true,
  });
});
