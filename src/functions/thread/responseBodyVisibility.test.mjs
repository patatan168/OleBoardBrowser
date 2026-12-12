import assert from "node:assert/strict";
import test from "node:test";
import { resolveLastVisibleResponseBodyNumber } from "./responseBodyVisibility.ts";

const items = [{ index: 10 }, { index: 11 }, { index: 12 }];
const itemLayouts = [
  { y: 0, height: 180 },
  { y: 180, height: 180 },
  { y: 360, height: 180 },
];
const bodyLayouts = new Map([
  [10, { y: 80, height: 80 }],
  [11, { y: 80, height: 80 }],
  [12, { y: 80, height: 80 }],
]);

function resolve(overrides = {}) {
  return resolveLastVisibleResponseBodyNumber({
    bodyLayouts,
    firstVisibleListIndex: 0,
    getItemLayout: (index) => itemLayouts[index],
    items,
    lastVisibleListIndex: 2,
    readMarkerHeight: 0,
    readMarkerResponseNumber: null,
    scrollOffset: 0,
    viewportHeight: 400,
    ...overrides,
  });
}

test("ヘッダーだけが画面下端に入ったレスを既読境界候補から除外する", () => {
  assert.equal(resolve(), 11);
});

test("本文の先頭が見えても最終行が画面外のレスを既読境界候補から除外する", () => {
  assert.equal(resolve({ viewportHeight: 519 }), 11);
});

test("本文の最終行まで表示領域に入ったレスを既読境界候補に含める", () => {
  assert.equal(resolve({ viewportHeight: 520 }), 12);
});

test("レス前方の既読線高を本文の実位置へ加算する", () => {
  assert.equal(
    resolve({
      readMarkerHeight: 36,
      readMarkerResponseNumber: 12,
      viewportHeight: 555,
    }),
    11,
  );
});

test("本文位置が未実測のレスは既読境界候補から除外する", () => {
  assert.equal(resolve({ bodyLayouts: new Map([[10, { y: 80, height: 80 }]]) }), 10);
});

test("NGプレースホルダーの実測矩形は本文の代替として候補に含める", () => {
  const placeholderLayouts = new Map(bodyLayouts);
  placeholderLayouts.set(12, { y: 20, height: 48 });
  assert.equal(resolve({ bodyLayouts: placeholderLayouts, viewportHeight: 428 }), 12);
});

test("NGプレースホルダーも最終行が画面外なら候補から除外する", () => {
  const placeholderLayouts = new Map(bodyLayouts);
  placeholderLayouts.set(12, { y: 20, height: 48 });
  assert.equal(resolve({ bodyLayouts: placeholderLayouts, viewportHeight: 427 }), 11);
});
