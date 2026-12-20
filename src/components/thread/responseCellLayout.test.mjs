/** ヘッダーの余白を広げても、文字の位置・強調範囲・本文の開始位置を維持する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { getResponseHeaderInsets } from "./responseCellLayout.ts";

for (const [horizontal, top] of [
  [4, 0],
  [14, 10],
  [24, 20],
]) {
  test(`左右${horizontal}dp・上${top}dpの余白全体で長押しできる配置を保つ`, () => {
    const { row, highlight } = getResponseHeaderInsets(horizontal, top);
    assert.ok(horizontal + row.marginHorizontal <= 0);
    assert.ok(top + row.marginTop <= 0);
    assert.equal(row.marginHorizontal + row.paddingHorizontal, 0);
    assert.equal(row.marginTop + row.paddingTop, 0);
    assert.equal(row.paddingBottom, 4);
    assert.equal(row.marginHorizontal + highlight.left, -6);
    assert.equal(row.marginHorizontal + highlight.right, -6);
    assert.equal(row.marginTop + highlight.top, -4);
    assert.equal(highlight.bottom, 0);
  });
}
