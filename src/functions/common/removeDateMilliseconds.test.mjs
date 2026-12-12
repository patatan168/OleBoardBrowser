import assert from "node:assert/strict";
import test from "node:test";
import { removeDateMilliseconds } from "./removeDateMilliseconds.ts";

test("一般的なDAT日時のミリ秒だけを除去する", () => {
  assert.equal(removeDateMilliseconds("2026/08/20(木) 17:08:05.70"), "2026/08/20(木) 17:08:05");
  assert.equal(removeDateMilliseconds("17:08:05.7 ID:abc"), "17:08:05 ID:abc");
});

test("時刻形式でない小数点やミリ秒のない日時は変更しない", () => {
  assert.equal(removeDateMilliseconds("version 17:ab:05.70"), "version 17:ab:05.70");
  assert.equal(removeDateMilliseconds("2026/08/20(木) 17:08:05"), "2026/08/20(木) 17:08:05");
});
