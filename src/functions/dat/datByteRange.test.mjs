import assert from "node:assert/strict";
import test from "node:test";
import { resolvePartialDatByteLength, shouldRefetchCompressedDat } from "./datByteRange.ts";

test("要求位置からDAT末尾まで揃った206応答だけ全体長を返す", () => {
  assert.equal(resolvePartialDatByteLength("bytes 100-999/1000", 100, 900), 1000);
  assert.equal(resolvePartialDatByteLength("bytes 100-199/1000", 100, 100), null);
});

test("要求開始位置または本文長が一致しない206応答を拒否する", () => {
  assert.equal(resolvePartialDatByteLength("bytes 101-199/1000", 100, 99), null);
  assert.equal(resolvePartialDatByteLength("bytes 100-199/1000", 100, 50), null);
});

test("不正な範囲と全長を持つ206応答を拒否する", () => {
  assert.equal(resolvePartialDatByteLength("bytes 200-100/1000", 200, 0), null);
  assert.equal(resolvePartialDatByteLength("bytes 100-199/199", 100, 100), null);
  assert.equal(resolvePartialDatByteLength("bytes 100-199/*", 100, 100), null);
  assert.equal(resolvePartialDatByteLength(null, 100, 100), null);
});

test("128KiB以上かつ全文の80%以上の末尾差分だけ全文圧縮へ切り替える", () => {
  assert.equal(shouldRefetchCompressedDat("bytes 32768-163839/163840", 32768), true);
  assert.equal(shouldRefetchCompressedDat("bytes 32769-163839/163840", 32769), false);
  assert.equal(shouldRefetchCompressedDat("bytes 30000-149999/150000", 30000), false);
  assert.equal(shouldRefetchCompressedDat("bytes 40000-199999/200000", 40000), true);
  assert.equal(shouldRefetchCompressedDat("bytes 40001-199999/200000", 40001), false);
});

test("欠損・開始位置不一致・不明な全長では圧縮切替を判断しない", () => {
  for (const range of [
    null,
    "bytes 1-199999/200000",
    "bytes 0-199998/200000",
    "bytes 0-199999/*",
    "bytes 0-9007199254740992/9007199254740993",
  ]) {
    assert.equal(shouldRefetchCompressedDat(range, 0), false);
  }
});
