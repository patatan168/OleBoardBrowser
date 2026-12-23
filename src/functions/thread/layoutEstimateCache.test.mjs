import assert from "node:assert/strict";
import test from "node:test";
import { getOrCreateLayoutEstimate } from "./layoutEstimateCache.ts";

test("同じレイアウトキーの高さ推定を再計算しない", () => {
  const cache = new Map();
  let calculations = 0;
  const calculate = () => {
    calculations += 1;
    return 123;
  };

  assert.equal(getOrCreateLayoutEstimate(cache, "response-1", calculate, 10), 123);
  assert.equal(getOrCreateLayoutEstimate(cache, "response-1", calculate, 10), 123);
  assert.equal(calculations, 1);
});

test("最近使った推定を残し、上限を超えた古い値だけ破棄する", () => {
  const cache = new Map();
  getOrCreateLayoutEstimate(cache, "a", () => 10, 2);
  getOrCreateLayoutEstimate(cache, "b", () => 20, 2);
  getOrCreateLayoutEstimate(cache, "a", () => 99, 2);
  getOrCreateLayoutEstimate(cache, "c", () => 30, 2);

  assert.deepEqual([...cache.keys()], ["a", "c"]);
  assert.equal(
    getOrCreateLayoutEstimate(cache, "b", () => 25, 2),
    25,
  );
  assert.deepEqual([...cache.keys()], ["c", "b"]);
});

test("不正な推定値を安全な最小高へ正規化する", () => {
  assert.equal(
    getOrCreateLayoutEstimate(new Map(), "nan", () => Number.NaN, 1),
    1,
  );
  assert.equal(
    getOrCreateLayoutEstimate(new Map(), "negative", () => -10, 1),
    1,
  );
});

test("推定高の再登録・一括解放・上限縮小を繰り返しても直近のキーだけを保持する", () => {
  const cache = new Map();
  const expected = new Map();
  for (let i = 0; i < 3000; i++) {
    if (i === 1500) {
      cache.clear();
      expected.clear();
    }
    const key = String((i % 4 === 0 ? i - 2 : i) % 37);
    const limit = i % 100 === 0 ? 3 : 20;
    const value = expected.get(key);
    assert.equal(
      getOrCreateLayoutEstimate(cache, key, () => i + 1, limit),
      value ?? i + 1,
    );
    expected.delete(key);
    expected.set(key, value ?? i + 1);
    if (value === undefined) while (expected.size > limit) expected.delete(expected.keys().next().value);
    assert.deepEqual([...cache], [...expected]);
  }
});
