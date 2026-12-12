/** 末尾絵文字の行高差を再現した幅と、端末密度・画面幅の変化を検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { getResponseBodyLayoutWidth } from "./responseBodyLayoutWidth.ts";

test("計測時に2行・表示時に1行になった63.75pxの境界を、実描画と同じ64pxへ揃える", () => {
  assert.equal(getResponseBodyLayoutWidth(63.75, 1), 64);
  assert.equal(getResponseBodyLayoutWidth(63.25, 1), 63);
});

test("Androidのfloat変換とceilで1px増やさず、端末が描画するpixel数を維持する", () => {
  for (const density of [1, 1.5, 2, 2.45, 2.625, 2.75, 2.8, 3, 3.5, 4]) {
    for (const pixels of [64, 436, 704, 788, 1017, 1080, 1440, 4096, 8192]) {
      const width = getResponseBodyLayoutWidth(pixels / density, density);
      const nativePixels = Math.fround(Math.fround(width) * Math.fround(density));
      assert.equal(Math.ceil(nativePixels), pixels, `density=${density}, pixels=${pixels}`);
      assert.equal(Math.round(width * density), pixels);
    }
  }
});

test("未計測・不正な幅と密度は表示へ渡さない", () => {
  for (const width of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.equal(getResponseBodyLayoutWidth(width, 2.625), 0);
  }
  for (const density of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.equal(getResponseBodyLayoutWidth(300, density), 0);
  }
});
