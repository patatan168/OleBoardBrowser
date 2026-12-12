import assert from "node:assert/strict";
import test from "node:test";
import {
  advanceResponseBodyRenderCount,
  getDeferredMediaMountHeight,
  getInitialResponseBodyRenderCount,
} from "./responseBodyRenderProgress.ts";

test("可視本文はviewportを埋める量を用意し、先読みと不正な推定は1ブロックから準備する", () => {
  assert.equal(getInitialResponseBodyRenderCount(11, 4160, 712), 3);
  assert.equal(getInitialResponseBodyRenderCount(5, 648, 712), 5);
  assert.equal(getInitialResponseBodyRenderCount(125, 18000, 712), 6);
  assert.equal(getInitialResponseBodyRenderCount(11, 4160, 0), 1);
  assert.equal(getInitialResponseBodyRenderCount(11, Number.NaN, 712), 1);
  assert.equal(getInitialResponseBodyRenderCount(1, 80, 712), 1);
});

test("再マウント時も長文ブロックを1フレームに1件だけ追加する", () => {
  const counts = [1];
  while (counts.at(-1) < 11) {
    counts.push(advanceResponseBodyRenderCount(counts.at(-1), 11));
  }

  assert.deepEqual(counts, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  assert.equal(advanceResponseBodyRenderCount(11, 11), 11);
});

test("直前の長文に末尾から入るときは高さ推定にかかわらず末尾まで準備する", () => {
  assert.equal(getInitialResponseBodyRenderCount(11, 4160, Number.POSITIVE_INFINITY), 11);
  assert.equal(getInitialResponseBodyRenderCount(11, Number.NaN, Number.POSITIVE_INFINITY), 11);
});

test("長文描画中も画像行と同じ高さを予約する", () => {
  assert.equal(getDeferredMediaMountHeight(180, false), 127);
  assert.equal(getDeferredMediaMountHeight(180, true), 169);
});
