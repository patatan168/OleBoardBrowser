import assert from "node:assert/strict";
import test from "node:test";
import { getThreadFileCachePrefix, isThreadFileCacheName, shouldUseThreadFileCache } from "./threadFileCachePolicy.ts";

test("ネイティブでは本文サイズにかかわらずファイル保存を選ぶ", () => {
  assert.equal(shouldUseThreadFileCache(true), true);
  assert.equal(shouldUseThreadFileCache(false), false);
});

test("同じURLは同じ安全な接頭辞へ変換する", () => {
  const threadUrl = "https://example.test/test/read.cgi/board/1234567890/";
  const prefix = getThreadFileCachePrefix(threadUrl);

  assert.equal(prefix, getThreadFileCachePrefix(threadUrl));
  assert.match(prefix, /^[0-9a-f]{16}-$/);
  assert.notEqual(prefix, getThreadFileCachePrefix(`${threadUrl}?different`));
});

test("キャッシュ参照には専用形式のファイル名だけを許可する", () => {
  assert.equal(isThreadFileCacheName("0123456789abcdef-abc-1.dat"), true);
  assert.equal(isThreadFileCacheName("0123456789abcdef-abc-1.json"), true);
  assert.equal(isThreadFileCacheName("../0123456789abcdef-abc-1.dat"), false);
  assert.equal(isThreadFileCacheName("0123456789abcdef-abc-1.txt"), false);
});
