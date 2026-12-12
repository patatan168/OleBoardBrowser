/** 既読線の位置と、線の上下にあるレスの補正範囲を検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  captureRefreshViewportAnchor,
  resolveReadBoundaryTransitionOffset,
  resolveRefreshViewportOffset,
  resolveVisibleReadBoundary,
} from "./visibleReadBoundary.ts";

const model = { heights: [100, 240, 100], indexForItemKey: Number, offsetForIndex: (i) => [0, 100, 340][i] };
test("セル先頭の既読線はそのセルのヘッダーを補正対象にしない", () => {
  assert.deepEqual(resolveVisibleReadBoundary(model, { itemKey: "2", edge: "start", height: 40 }, 150, 300), {
    index: 2,
    offset: 340,
    includeItem: false,
  });
});
test("旧末尾の既読線は末尾レス自身のヘッダーも補正する", () => {
  assert.deepEqual(resolveVisibleReadBoundary(model, { itemKey: "1", edge: "end", height: 40 }, 150, 300), {
    index: 1,
    offset: 300,
    includeItem: true,
  });
});
test("画面外の既読線は通常のスクロール補正に介入しない", () => {
  assert.equal(resolveVisibleReadBoundary(model, { itemKey: "2", edge: "start", height: 40 }, 0, 250), null);
  assert.equal(resolveVisibleReadBoundary(model, undefined, 0, 500), null);
});

test("既読線が画面の上端・下端で一部だけ見える間も、同じ位置を補正する", () => {
  const marker = { itemKey: "2", edge: "start", height: 40 };
  for (const offset of [160, 360]) {
    assert.equal(resolveVisibleReadBoundary(model, marker, offset, 200)?.offset, 340);
  }
  assert.equal(resolveVisibleReadBoundary(model, marker, 140, 200), null);
  assert.equal(resolveVisibleReadBoundary(model, marker, 380, 200), null);
});

test("高さモデルの切替で、同じ既読線が下端に触れているときも前後の高さ差を除く", () => {
  const before = makeHeightModel([100, 240, 140, 70]);
  const after = makeHeightModel([120, 270, 200, 70]);
  const marker = { itemKey: "2", edge: "start", height: 40 };
  assert.equal(resolveReadBoundaryTransitionOffset(before, after, marker, marker, 160, 200), 210);
});

test("既読線の付け替えでは同じ境界だけを引き継ぎ、既読範囲が進んだ線は新しい位置に出す", () => {
  const before = makeHeightModel([100, 280]);
  const after = makeHeightModel([120, 240, 140]);
  const oldMarker = { itemKey: "1", edge: "end", height: 40 };
  const relocated = { itemKey: "2", edge: "start", height: 40 };
  const advanced = { itemKey: "2", edge: "end", height: 40 };
  assert.equal(resolveReadBoundaryTransitionOffset(before, after, oldMarker, relocated, 160, 200), 180);
  assert.equal(resolveReadBoundaryTransitionOffset(before, after, oldMarker, advanced, 160, 200), null);
  assert.equal(resolveReadBoundaryTransitionOffset(before, after, oldMarker, relocated, 0, 200), null);
});

test("画面下端にかかるレスの高さを更新前後で追従し、画面より下の高さは位置に含めない", () => {
  const before = makeHeightModel([100, 240, 100, 70]);
  const anchor = captureRefreshViewportAnchor(before, undefined, 80, 200);
  assert.equal(resolveRefreshViewportOffset(makeHeightModel([120, 268, 100, 170]), undefined, anchor, 200), 128);
  assert.equal(resolveRefreshViewportOffset(makeHeightModel([80, 212, 100, 70]), undefined, anchor, 200), 32);
});

test("末尾レスの後ろに移動した既読線を画面下端へ収め、新着レスの高さは含めない", () => {
  const anchor = captureRefreshViewportAnchor(makeHeightModel([100, 240]), undefined, 140, 200);
  const marker = { itemKey: "2", edge: "start", height: 36 };
  assert.equal(resolveRefreshViewportOffset(makeHeightModel([100, 260, 136]), marker, anchor, 200), 196);
  assert.equal(resolveRefreshViewportOffset(makeHeightModel([100, 260, 236]), marker, anchor, 200), 196);
});

test("既読線が旧末尾レスの末端から新着の先頭へ移っても、線の高さを重複して数えない", () => {
  const anchor = captureRefreshViewportAnchor(
    makeHeightModel([100, 276]),
    { itemKey: "1", edge: "end", height: 36 },
    176,
    200,
  );
  const marker = { itemKey: "2", edge: "start", height: 36 };
  assert.equal(resolveRefreshViewportOffset(makeHeightModel([100, 240, 136]), marker, anchor, 200), 176);
});

test("すでに下端にある既読線は直後のヘッダーの高さが変わっても動かさない", () => {
  const marker = { itemKey: "2", edge: "start", height: 36 };
  const anchor = captureRefreshViewportAnchor(makeHeightModel([100, 240, 136]), marker, 176, 200);
  assert.equal(resolveRefreshViewportOffset(makeHeightModel([100, 240, 186]), marker, anchor, 200), 176);
});

test("基準レスが大きく縮んでも、画面下端を直前のレスまで戻さない", () => {
  const before = makeHeightModel([500, 700, 100]);
  const anchor = captureRefreshViewportAnchor(before, undefined, 450, 200);
  assert.equal(resolveRefreshViewportOffset(makeHeightModel([500, 80, 100]), undefined, anchor, 200), 300);
  // 計測が再び伸びた場合は、更新開始時に記録した位置を使う。
  assert.equal(resolveRefreshViewportOffset(before, undefined, anchor, 200), 450);
});

test("画面下端にかかる末尾の既読線は、新着の先頭に移って高さが変わっても相対位置を保つ", () => {
  const previousMarker = { itemKey: "1", edge: "end", height: 36 };
  const anchor = captureRefreshViewportAnchor(makeHeightModel([100, 276]), previousMarker, 166, 200);
  const nextMarker = { itemKey: "2", edge: "start", height: 48 };
  assert.equal(resolveRefreshViewportOffset(makeHeightModel([100, 240, 148]), nextMarker, anchor, 200), 178);
});

test("旧一覧が画面内に収まるときは先頭を維持し、基準レスが削除された場合は位置を引き継がない", () => {
  assert.equal(captureRefreshViewportAnchor(makeHeightModel([100]), undefined, 0, 200), null);
  const anchor = captureRefreshViewportAnchor(makeHeightModel([100, 240]), undefined, 140, 200);
  assert.equal(resolveRefreshViewportOffset(makeHeightModel([100]), undefined, anchor, 200), null);
});

/** 実測高の列と、表示順を保持する仮想リストのモデルを作る。 */
function makeHeightModel(heights) {
  const ends = heights.map((_, index) => heights.slice(0, index + 1).reduce((total, height) => total + height, 0));
  return {
    heights,
    totalHeight: ends.at(-1) ?? 0,
    getItemKey: (index) => (index >= 0 && index < heights.length ? String(index) : undefined),
    indexForItemKey: (key) => (Number(key) < heights.length ? Number(key) : -1),
    indexAtOffset: (offset) =>
      Math.max(
        0,
        ends.findIndex((end) => offset < end),
      ),
    offsetForIndex: (index) => ends[index - 1] ?? 0,
  };
}
