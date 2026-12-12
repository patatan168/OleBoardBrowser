/** 行末に残った幅ではブロックを分断せず、描画と同じ行詰めで推定する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { estimateResponseHeaderBlockLines, getResponseHeaderBlockGap } from "./responseHeaderFlow.ts";

test("合計幅は2行以内でも各ブロックが同居できなければ3行になる", () => {
  assert.equal(estimateResponseHeaderBlockLines([60, 60, 60], 100, 3), 3);
});

test("名前・ワッチョイと件数・日時・IDと件数は、入る限り同じ行へ詰める", () => {
  const blocks = [15, 90, 115, 120, 70];
  assert.equal(estimateResponseHeaderBlockLines(blocks, 430, 3), 1);
  assert.equal(estimateResponseHeaderBlockLines(blocks, 240, 3), 2);
  assert.equal(estimateResponseHeaderBlockLines(blocks, 130, 3), 4);
});

test("境界ちょうどまで詰め、ブロック間隔は行の前後に加算しない", () => {
  assert.equal(estimateResponseHeaderBlockLines([47, 50], 100, 3), 1);
  assert.equal(estimateResponseHeaderBlockLines([47, 50.01], 100, 3), 2);
  assert.equal(getResponseHeaderBlockGap(12), 3);
  assert.equal(getResponseHeaderBlockGap(20), 5);
});

test("画面幅より長い名前だけは複数行になり、次ブロックはその下へ送る", () => {
  assert.equal(estimateResponseHeaderBlockLines([20, 240, 30], 100, 3), 5);
  assert.equal(estimateResponseHeaderBlockLines([], 0, 3), 1);
});

test("番号の隣に名前を置いた幅で折り返し、残りのブロックを次の行へ流す", () => {
  assert.equal(estimateResponseHeaderBlockLines([20, 78], 100, 3, true), 2);
  assert.equal(estimateResponseHeaderBlockLines([20, 240, 30], 100, 3, true), 5);
  assert.equal(estimateResponseHeaderBlockLines([20, 77], 100, 3, true), 1);
  assert.equal(estimateResponseHeaderBlockLines([20, 15, 30], 100, 3, true), 1);
});
