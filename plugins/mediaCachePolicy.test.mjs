/** 共有ポリシーと生成されるネイティブ規則の同期を保証する。 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const { policy, validateMediaCachePolicy, createNativeMediaCachePolicy } = require("./mediaCachePolicy.js");

test("全環境の既定値・下限・固定値・保存先を共有ポリシーから取得する", () => {
  assert.deepEqual(Object.fromEntries(Object.entries(policy.caches).map(([key, spec]) => [key, spec.defaultMb])), {
    imageMb: 300,
    videoMb: 600,
    animatedOriginalMb: 400,
    videoThumbnailMb: 64,
  });
  assert.equal(policy.range.minimumMb, 200);
  assert.equal(policy.caches.videoThumbnailMb.fixed, true);
  assert.equal(policy.storage.androidPreferencesName, "MediaCacheLimits");
  assert.equal(policy.storage.asyncStorageKey, "media-cache-limits-v1");
});

test("既定値と可変範囲の矛盾をビルド前に検出する", () => {
  assert.throws(() => validateMediaCachePolicy({ ...policy, range: { minimumMb: 9000, maximumMb: 100 } }), /範囲/);
  const altered = structuredClone(policy);
  altered.caches.imageMb.defaultMb = 100;
  assert.throws(() => validateMediaCachePolicy(altered), /imageMb/);
});

test("ネイティブ規則は生成結果と一致し、ポリシー変更で検査に失敗する", async () => {
  const actual = await readFile(
    new URL(
      "../modules/android-animated-image/android/src/main/java/expo/modules/androidanimatedimage/MediaCachePolicy.generated.kt",
      import.meta.url,
    ),
    "utf8",
  );
  assert.equal(actual, createNativeMediaCachePolicy(policy));
  const changed = structuredClone(policy);
  changed.caches.imageMb.defaultMb = 350;
  assert.notEqual(actual, createNativeMediaCachePolicy(changed));
});
