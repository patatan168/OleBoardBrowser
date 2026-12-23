import assert from "node:assert/strict";
import test from "node:test";
import { isResponseHeaderLayoutHint } from "./responseTextMetrics.ts";

test("ヘッダーの高さヒントは7項目すべてが非負の安全な整数の場合だけ再利用する", () => {
  const valid = [0, 55, 100, 110, 220, 100, 0];
  assert.equal(isResponseHeaderLayoutHint(valid), true);
  for (const value of [
    null,
    valid.slice(1),
    new Array(7),
    [...valid, 0],
    ...[-1, 1.5, NaN, 2 ** 53].map((x) => [...valid.slice(1), x]),
  ]) {
    assert.equal(isResponseHeaderLayoutHint(value), false);
  }
});
