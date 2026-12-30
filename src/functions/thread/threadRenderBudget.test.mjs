import assert from "node:assert/strict";
import test from "node:test";
import { getPopupDrawReserve, getThreadDrawDistance, getThreadMediaReserve } from "./threadRenderBudget.ts";
import { calculateVirtualizedRenderRange } from "./virtualizedRenderRange.ts";

const GiB = 1024 ** 3;

test("RAMが不明・少量の場合は従来の前後描画距離を維持する", () => {
  for (const memory of [null, 0, -1, Number.NaN, Number.POSITIVE_INFINITY, 3 * GiB, 4 * GiB - 1]) {
    assert.equal(getThreadDrawDistance(750, memory), 1200);
    assert.equal(getThreadDrawDistance(2000, memory), 1600);
  }
});

test("OSが認識するRAMの境界で段階的に拡大し、タブレットでも上限を守る", () => {
  assert.equal(getThreadDrawDistance(750, 4 * GiB), 1500);
  assert.equal(getThreadDrawDistance(750, 6 * GiB - 1), 1500);
  assert.equal(getThreadDrawDistance(750, 6 * GiB), 1800);
  assert.equal(getThreadDrawDistance(2000, 4 * GiB), 2000);
  assert.equal(getThreadDrawDistance(2000, 16 * GiB), 2400);
});

test("初回の未確定高や不正な高さで描画距離が不正にならない", () => {
  for (const height of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, 100]) {
    assert.equal(getThreadDrawDistance(height, 8 * GiB), 800);
  }
});

test("画像の準備範囲は未計測時に広げず、画面高と端末の描画予算の両方で制限する", () => {
  assert.equal(getThreadMediaReserve(1200, 0), 0);
  assert.equal(getThreadMediaReserve(1200, Number.NaN), 0);
  assert.equal(getThreadMediaReserve(0, 750), 0);
  assert.equal(getThreadMediaReserve(1200, 1000), 3600);
  assert.equal(getThreadMediaReserve(1800, 750), 3375);
});

test("通常時も画像の先読みを広げた時も短いレスの描画件数上限と可視範囲を維持する", () => {
  for (const memory of [null, 4 * GiB, 8 * GiB]) {
    const drawDistance = getThreadDrawDistance(750, memory);
    for (const distance of [drawDistance, getThreadMediaReserve(drawDistance, 750)]) {
      const range = calculateVirtualizedRenderRange({
        beforeItemLimit: 56,
        drawDistance: distance,
        indexAtOffset: (offset) => Math.min(999, Math.floor(offset / 40)),
        itemCount: 1000,
        logicalOffset: 12000,
        maxRenderedItems: 96,
        viewportHeight: 750,
      });
      assert.ok(range.rendered.end - range.rendered.start + 1 <= 96);
      assert.ok(range.rendered.start <= range.visible.start);
      assert.ok(range.rendered.end >= range.visible.end);
    }
  }
});

test("ポップアップの前後の描画予算は端でも合計を維持し、内容のない側に使わない", () => {
  const distance = getThreadDrawDistance(750, 3 * GiB);
  const reserveAt = (offset) => getPopupDrawReserve(distance, 750, offset, 10750);
  assert.deepEqual(reserveAt(0), { before: 0, after: 4800 });
  assert.deepEqual(reserveAt(5000), { before: 2400, after: 2400 });
  assert.deepEqual(reserveAt(9500), { before: 4300, after: 500 });
  assert.deepEqual(reserveAt(10100), { before: 4800, after: 0 });
  assert.deepEqual(getPopupDrawReserve(2400, 750, 200, 1200), { before: 200, after: 250 });
  assert.deepEqual(getPopupDrawReserve(2400, 750, 0, 50000), { before: 0, after: 6000 });
  assert.deepEqual(getPopupDrawReserve(2400, 0, 0, 50000), { before: 0, after: 0 });
});
