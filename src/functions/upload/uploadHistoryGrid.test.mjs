import assert from "node:assert/strict";
import test from "node:test";
import { getUploadHistoryGridMetrics } from "./uploadHistoryGrid.ts";

test("スマホ幅では余白を均等利用する3列グリッドになる", () => {
  for (const width of [320, 360, 393, 430]) {
    const metrics = getUploadHistoryGridMetrics(width);
    assert.equal(metrics.columnCount, 3);
    assert.ok(metrics.itemWidth > 0);
    assert.ok(
      Math.abs(metrics.itemWidth * metrics.columnCount + 8 * (metrics.columnCount - 1) - metrics.contentWidth) < 0.001,
    );
  }
});

test("タブレットでは幅に応じて列を増やし、広い画面でもカードを巨大化させない", () => {
  assert.equal(getUploadHistoryGridMetrics(768).columnCount, 6);
  assert.equal(getUploadHistoryGridMetrics(1200).columnCount, 8);
  assert.equal(getUploadHistoryGridMetrics(1200).contentWidth, 936);
});
