/** JS側の描画範囲が止まっていても、画面側の仮表示が追従し続ける契約を検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  getScrollPlaceholderLineCount,
  hasVisibleScrollPlaceholderGap,
  resolveScrollPlaceholderBackground,
  resolveScrollPlaceholderLine,
  resolveScrollPlaceholderPatternClip,
} from "./scrollPlaceholderGeometry.ts";

test("まとめた模様の切り取りは、線ごとの表示と位置・太さ・遮蔽が一致する", () => {
  for (const coverage of [
    {
      contentEnd: 2000,
      ranges: [
        { start: 107, end: 299 },
        { start: 523, end: 897 },
      ],
    },
    { contentEnd: 771, ranges: [{ start: -20, end: 45 }] },
    { contentEnd: 10000, ranges: [] },
  ]) {
    for (const offset of [-15, 0, 2, 31, 32, 95, 96, 107, 298, 500, 750, 1100, 9000]) {
      const height = 613;
      const phase = Math.floor(offset / 96) * 96 - offset;
      const clips = Array.from({ length: coverage.ranges.length + 1 }, (_, gap) =>
        resolveScrollPlaceholderPatternClip(gap, offset, height, coverage),
      );
      for (let index = 0; index < getScrollPlaceholderLineCount(height); index++) {
        const previous = resolveScrollPlaceholderLine(index, offset, coverage);
        const expected = previous.visible
          ? Math.max(0, Math.min(height, previous.translateY + 7) - Math.max(0, previous.translateY))
          : 0;
        const actual = clips.reduce((sum, clip) => {
          if (clip.height <= 0) return sum;
          const scale = clip.height / height;
          const inverseScale = height / clip.height;
          // clip移動×clip倍率×逆倍率×模様移動の順に合成した実際の画面座標。
          const top = clip.translateY + scale * inverseScale * (clip.patternTranslation + index * 32);
          assert.ok(Math.abs(top - (phase + index * 32)) < 1e-8);
          return sum + Math.max(0, Math.min(clip.translateY + clip.height, top + 7) - Math.max(clip.translateY, top));
        }, 0);
        assert.ok(Math.abs(actual - expected) < 1e-8, `offset=${offset}, line=${index}: ${actual} != ${expected}`);
      }
    }
  }
});

test("画面全体が実レスで覆われる間は停止し、隙間が画面に入る境界で再開する", () => {
  const coverage = {
    contentEnd: 1000,
    ranges: [
      { start: 0, end: 400 },
      { start: 500, end: 800 },
    ],
  };
  assert.equal(hasVisibleScrollPlaceholderGap(0, 400, coverage), false);
  assert.equal(hasVisibleScrollPlaceholderGap(0, 401, coverage), true);
  assert.equal(hasVisibleScrollPlaceholderGap(400, 100, coverage), true);
  assert.equal(hasVisibleScrollPlaceholderGap(500, 300, coverage), false);
  assert.equal(hasVisibleScrollPlaceholderGap(500, 301, coverage), true);
  assert.equal(hasVisibleScrollPlaceholderGap(1000, 600, coverage), false);
  assert.equal(hasVisibleScrollPlaceholderGap(0, 600, { contentEnd: 0, ranges: [] }), false);
  assert.equal(hasVisibleScrollPlaceholderGap(Number.NaN, 600, coverage), false);
});

test("簡易背景は未描画区間だけを埋め、透過した通常レスには重ならない", () => {
  const coverage = {
    contentEnd: 1000,
    ranges: [
      { start: 100, end: 200 },
      { start: 400, end: 600 },
    ],
  };
  assert.deepEqual(
    [0, 1, 2].map((index) => resolveScrollPlaceholderBackground(index, 50, 800, coverage)),
    [
      { translateY: 0, height: 50 },
      { translateY: 150, height: 200 },
      { translateY: 550, height: 250 },
    ],
  );
  assert.deepEqual(resolveScrollPlaceholderBackground(0, 150, 40, coverage), { translateY: 0, height: 0 });
});

test("高速移動先の背景を覆い、本文末尾と空データでは背景画像を隠さない", () => {
  const coverage = { contentEnd: 10000, ranges: [{ start: -100, end: 200 }] };
  assert.deepEqual(resolveScrollPlaceholderBackground(1, 5000, 800, coverage), { translateY: 0, height: 800 });
  assert.deepEqual(resolveScrollPlaceholderBackground(1, 9900, 800, coverage), { translateY: 0, height: 100 });
  assert.equal(resolveScrollPlaceholderBackground(0, 0, 800, { contentEnd: 0, ranges: [] }).height, 0);
  assert.equal(resolveScrollPlaceholderBackground(1, 0, 800, { contentEnd: 10000, ranges: [] }).height, 0);
  assert.equal(resolveScrollPlaceholderBackground(0, Number.NaN, 800, coverage).height, 0);
});

test("JSの描画範囲を固定したまま遠方へ移動しても、画面を覆う仮表示が出る", () => {
  const coverage = { contentEnd: 1000000, ranges: [{ start: 0, end: 2400 }] };
  const count = getScrollPlaceholderLineCount(800);
  assert.equal(count, 28);
  for (const offset of [0, 100, 2000]) {
    assert.equal(resolveScrollPlaceholderLine(3, offset, coverage).visible, false);
  }
  for (const offset of [50000, 800000, 5000]) {
    const lines = Array.from({ length: count }, (_, i) => resolveScrollPlaceholderLine(i, offset, coverage));
    assert.ok(lines.every((line) => line.visible));
    assert.ok(lines[0].translateY <= 0);
    assert.ok(lines.at(-1).translateY >= 800 - 32);
  }
});

test("生成済みレスは部分的な接触でも遮蔽し、背景画像越しに線を残さない", () => {
  const coverage = {
    contentEnd: 2000,
    ranges: [
      { start: 100, end: 199 },
      { start: 300, end: 400 },
    ],
  };
  assert.equal(resolveScrollPlaceholderLine(3, 0, coverage).visible, false); // 96..103
  assert.equal(resolveScrollPlaceholderLine(4, 0, coverage).visible, false);
  assert.equal(resolveScrollPlaceholderLine(7, 0, coverage).visible, true);
  assert.equal(resolveScrollPlaceholderLine(10, 0, coverage).visible, false);
  assert.equal(resolveScrollPlaceholderLine(13, 0, coverage).visible, true);
});

test("本文外・末尾の更新領域・空データでは表示しない", () => {
  assert.equal(resolveScrollPlaceholderLine(0, -10, { contentEnd: 100, ranges: [] }).visible, false);
  assert.equal(resolveScrollPlaceholderLine(4, 0, { contentEnd: 100, ranges: [] }).visible, false);
  assert.equal(resolveScrollPlaceholderLine(0, 0, { contentEnd: 0, ranges: [] }).visible, false);
  assert.equal(resolveScrollPlaceholderLine(0, Number.NaN, { contentEnd: 100, ranges: [] }).visible, false);
  assert.equal(getScrollPlaceholderLineCount(0), 0);
  assert.equal(getScrollPlaceholderLineCount(Number.NaN), 0);
});

test("描画完了の新しい範囲を渡すと、同じスクロール位置で仮表示が消える", () => {
  const offset = 20000;
  assert.equal(resolveScrollPlaceholderLine(3, offset, { contentEnd: 50000, ranges: [] }).visible, true);
  assert.equal(
    resolveScrollPlaceholderLine(3, offset, {
      contentEnd: 50000,
      ranges: [{ start: 19000, end: 23000 }],
    }).visible,
    false,
  );
});

test("位置補正済みの負の開始位置も遮蔽し、模様の3行周期をスクロール境界で保つ", () => {
  assert.equal(
    resolveScrollPlaceholderLine(0, 0, {
      contentEnd: 1000,
      ranges: [{ start: -500, end: 200 }],
    }).visible,
    false,
  );
  const coverage = { contentEnd: 2000, ranges: [] };
  assert.equal(resolveScrollPlaceholderLine(3, 95, coverage).translateY, 1);
  assert.equal(resolveScrollPlaceholderLine(0, 96, coverage).translateY, 0);
});
