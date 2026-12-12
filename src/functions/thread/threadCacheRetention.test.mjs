import assert from "node:assert/strict";
import test from "node:test";
import { MAX_THREAD_CACHE_CHARACTERS, trimThreadCacheEntries } from "./threadCacheRetention.ts";

const createEntry = (url, cacheTextLength) => ({
  url,
  hasCache: true,
  cacheTextLength,
});

test("2,000,000文字を超えるメモ帳スレを保持する", () => {
  const memoThread = createEntry("memo", 2_210_000);

  const result = trimThreadCacheEntries([memoThread]);

  assert.equal(MAX_THREAD_CACHE_CHARACTERS, 5_000_000);
  assert.deepEqual(result, { entries: [memoThread], removedUrls: [] });
});

test("5,000,000文字ちょうどまで単一スレッドを保持する", () => {
  const largeThread = createEntry("large", 5_000_000);

  const result = trimThreadCacheEntries([largeThread]);

  assert.deepEqual(result, { entries: [largeThread], removedUrls: [] });
});

test("合計上限を超えた場合は古いキャッシュから外す", () => {
  const newest = createEntry("newest", 2_210_000);
  const older = createEntry("older", 2_900_000);

  const result = trimThreadCacheEntries([newest, older]);

  assert.deepEqual(result, {
    entries: [newest, { ...older, hasCache: false, cacheTextLength: 0 }],
    removedUrls: ["older"],
  });
});

test("小さい合計上限でも新しいキャッシュを優先する", () => {
  const newest = createEntry("newest", 2_210_000);
  const older = createEntry("older", 1_900_000);

  const result = trimThreadCacheEntries([newest, older], 3_000_000);

  assert.deepEqual(result.removedUrls, ["older"]);
  assert.equal(result.entries[0]?.hasCache, true);
});
