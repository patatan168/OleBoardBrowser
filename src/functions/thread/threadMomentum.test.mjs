/** 時刻とレス数からの勢いを計算し、同値の並びと異常な作成時刻を確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { formatThreadMomentum, getThreadMomentum, sortThreadsByMomentum } from "./threadMomentum.ts";

const now = 2000000000000;
const day = 86400000;
const thread = (key, responseCount) => ({ key: String(key), responseCount });
test("勢いの表示は整数化・桁区切り・異常値を含めて従来の日本語表記を保つ", () => {
  for (const value of [0, -1, -0, 0.49, 0.5, 999.5, 1234567.89, Number.NaN, Infinity, -Infinity]) {
    assert.equal(formatThreadMomentum(value), Math.max(0, Math.round(value)).toLocaleString("ja-JP"));
  }
});
test("作成から1日と半日のレス数を1日あたりへ換算する", () => {
  assert.equal(getThreadMomentum(thread((now - day) / 1000, 100), now), 100);
  assert.equal(getThreadMomentum(thread((now - day / 2) / 1000, 100), now), 200);
});
test("未来・不正・非正キーの勢いを0とし、作成直後を1ミリ秒で扱う", () => {
  for (const key of ["invalid", 0, -1, (now + 1000) / 1000]) assert.equal(getThreadMomentum(thread(key, 10), now), 0);
  assert.equal(getThreadMomentum(thread(now / 1000, 1), now), day);
});
test("勢い順は元配列を変更せず、同値なら元の順序を維持する", () => {
  const a = thread((now - day) / 1000, 100),
    b = thread((now - day / 2) / 1000, 100),
    c = thread((now - day / 2) / 1000, 50);
  const input = [a, b, c];
  assert.deepEqual(sortThreadsByMomentum(input, now), [b, a, c]);
  assert.deepEqual(input, [a, b, c]);
});
