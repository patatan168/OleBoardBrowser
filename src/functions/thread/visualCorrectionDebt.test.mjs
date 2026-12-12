import assert from "node:assert/strict";
import test from "node:test";
import {
  getNextVisualCorrectionDebt,
  resolveUserScrollCorrectionRebaseOffset,
  shouldApplyVisualCorrectionImmediately,
} from "./visualCorrectionDebt.ts";

test("微小な高さ補正は複数フレームへ分散し、最終値へ収束する", () => {
  let displayed = 0;
  const frames = [];
  while (displayed !== 2) {
    displayed = getNextVisualCorrectionDebt(displayed, 2);
    frames.push(displayed);
    assert.ok(frames.length < 10);
  }
  assert.ok(frames.length > 1);
  assert.equal(frames.at(-1), 2);
});

test("負方向の補正も目標を通り越さず収束する", () => {
  let displayed = 1.8;
  while (displayed !== -0.2) {
    const next = getNextVisualCorrectionDebt(displayed, -0.2);
    assert.ok(next <= displayed);
    assert.ok(next >= -0.2);
    displayed = next;
  }
});

test("大きな単発補正だけを即時反映する", () => {
  assert.equal(shouldApplyVisualCorrectionImmediately(2.49), false);
  assert.equal(shouldApplyVisualCorrectionImmediately(-2.5), true);
});

test("操作終了時は未表示の論理補正を捨て、画面へ反映済みの補正だけで位置を保つ", () => {
  const physicalOffset = 1_000;
  const logicalCorrectionDebt = 500;
  const visualCorrectionDebt = 40;
  const itemTop = 1_800;
  const rebasedOffset = resolveUserScrollCorrectionRebaseOffset(physicalOffset, visualCorrectionDebt, 2_000);

  assert.equal(rebasedOffset, 1_040);
  assert.notEqual(rebasedOffset, physicalOffset + logicalCorrectionDebt);
  assert.equal(itemTop - visualCorrectionDebt - physicalOffset, itemTop - rebasedOffset);
});

test("操作終了時のリベース位置をスクロール可能範囲へ収める", () => {
  assert.equal(resolveUserScrollCorrectionRebaseOffset(10, -30, 2_000), 0);
  assert.equal(resolveUserScrollCorrectionRebaseOffset(1_990, 30, 2_000), 2_000);
});
