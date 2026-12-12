import assert from "node:assert/strict";
import test from "node:test";
import { getVideoThumbnailDiskFileName } from "./videoThumbnailDiskCacheKey.ts";

test("同じ動画キャッシュキーは同じ固定長JPEGファイル名になる", () => {
  const cacheKey = "https://files.example.com/media/sample.mp4?token=abc";
  const fileName = getVideoThumbnailDiskFileName(cacheKey);
  assert.equal(fileName, getVideoThumbnailDiskFileName(cacheKey));
  assert.match(fileName, /^v1-[0-9a-f]{8}-[0-9a-f]{8}-[0-9a-z]+\.jpg$/);
  assert.ok(fileName.length < 64);
});

test("異なる動画キャッシュキーは別のJPEGファイル名になる", () => {
  assert.notEqual(
    getVideoThumbnailDiskFileName("https://files.example.com/a.mp4"),
    getVideoThumbnailDiskFileName("https://files.example.com/b.mp4"),
  );
});
