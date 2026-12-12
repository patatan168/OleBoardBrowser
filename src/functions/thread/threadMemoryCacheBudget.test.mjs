import assert from "node:assert/strict";
import test from "node:test";
import { getThreadMemoryCacheLimit } from "./threadMemoryCacheBudget.ts";

const GiB = 1024 ** 3;

test("端末RAMに応じて1〜4スレッドへ段階的に制限する", () => {
  for (const memory of [0, 3 * GiB, 4 * GiB - 1]) assert.equal(getThreadMemoryCacheLimit(memory), 1);
  for (const memory of [null, Number.NaN, 4 * GiB, 6 * GiB - 1]) {
    assert.equal(getThreadMemoryCacheLimit(memory), 2);
  }
  assert.equal(getThreadMemoryCacheLimit(6 * GiB), 3);
  assert.equal(getThreadMemoryCacheLimit(8 * GiB - 1), 3);
  assert.equal(getThreadMemoryCacheLimit(8 * GiB), 4);
  assert.equal(getThreadMemoryCacheLimit(24 * GiB), 4);
});
