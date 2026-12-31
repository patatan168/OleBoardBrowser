/** 一覧とビューアーが共有する静止フレームの取得と失敗後の再試行を検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

function createThumbnailApi(
  getCachePathAsync,
  createGifThumbnailFile = assert.fail,
  { source = (uri) => ({ uri }), writeToCacheAsync = async () => {}, manipulator = {} } = {},
) {
  const image = { Image: { getCachePathAsync, writeToCacheAsync } };
  const cache = loadProjectModule(new URL("./imageCacheTasks.ts", import.meta.url), {
    "expo-image": image,
  });
  return {
    ...cache,
    ...loadProjectModule(new URL("./animatedImageThumbnail.ts", import.meta.url), {
      "./imageCacheTasks": cache,
      "expo-file-system": {
        File: class {
          exists = true;
          size = 20;
          uri = "file:///thumbnail.png";
          delete() {}
        },
        Paths: { cache: {} },
      },
      "expo-image": image,
      "expo-image-manipulator": manipulator,
      "react-native": { Platform: { OS: "android" } },
      "@/functions/media/androidAnimatedImageDownload": { createGifThumbnailFile },
      "@/functions/media/animatedImageOriginalDiskCache": {},
      "@/functions/media/mediaPreviewCache": { getMediaPreviewImageSource: source },
      "@/functions/media/mediaHttpFailure": { shouldStopMediaAutoRetry: () => false },
    }),
  };
}

test("一覧とビューアーが同じGIFを要求しても照会と生成は一度だけ行う", async () => {
  const url = "https://example.invalid/image?fm=%67if";
  const lookup = Promise.withResolvers();
  let reads = 0;
  let conversions = 0;
  const api = createThumbnailApi(
    () => {
      reads++;
      return lookup.promise;
    },
    async () => {
      conversions++;
      return true;
    },
  );
  const thumbnail = api.getAnimatedImageThumbnailSource(url);
  const placeholder = api.getAnimatedImagePlaceholderSource(url);
  lookup.resolve(null);
  const [first, second] = await Promise.all([thumbnail, placeholder]);
  assert.equal(reads, 1);
  assert.equal(conversions, 1);
  assert.equal(first.cacheKey, api.getAnimatedImageThumbnailCacheKey(url));
  assert.equal(second.cacheKey, first.cacheKey);
});

test("失敗した生成を保持せず、次の照会で保存済みフレームを使う", async () => {
  const url = "https://example.invalid/image.gif";
  let reads = 0;
  const api = createThumbnailApi(
    async () => (++reads === 1 ? null : "/preview"),
    async () => false,
  );
  assert.equal(await api.getAnimatedImagePlaceholderSource(url), null);
  assert.equal((await api.getAnimatedImageThumbnailSource(url)).cacheKey, api.getAnimatedImageThumbnailCacheKey(url));
  assert.equal(reads, 2);
});

test("通常の静止画は静止フレーム用キャッシュを照会しない", async () => {
  const api = createThumbnailApi(assert.fail);
  const url = "https://example.invalid/still.png";
  assert.equal(await api.getAnimatedImagePlaceholderSource(url), null);
  assert.equal((await api.getAnimatedImageThumbnailSource(url)).uri, url);
});

test("修復後のGIFは旧キーへの照会と混ぜず、取得済みの修復ファイルから生成する", async () => {
  const url = "https://example.invalid/photo.gif";
  const repaired = `${url}#ole-cache-repair-1-1`;
  let key = url;
  const writes = [];
  const old = Promise.withResolvers();
  const api = createThumbnailApi(
    async (k) =>
      k === repaired ? "/repaired.gif" : k === api.getAnimatedImageThumbnailCacheKey(url) ? old.promise : null,
    assert.fail,
    {
      source: (uri) => ({ uri, cacheKey: key, headers: { Accept: "image/gif" } }),
      writeToCacheAsync: async (_, k) => writes.push(k),
      manipulator: {
        SaveFormat: { PNG: "png" },
        ImageManipulator: {
          manipulate(uri) {
            assert.equal(uri, "file:///repaired.gif");
            return {
              release() {},
              renderAsync: async () => ({
                width: 1,
                height: 1,
                release() {},
                saveAsync: async () => ({ uri: "file:///thumbnail.png" }),
              }),
            };
          },
        },
      },
    },
  );
  const before = api.getAnimatedImagePlaceholderSource(url);
  key = repaired;
  const after = await api.getAnimatedImagePlaceholderSource(url);
  old.resolve("/old.png");
  assert.equal((await before).cacheKey, api.getAnimatedImageThumbnailCacheKey(url));
  assert.equal(after.cacheKey, api.getAnimatedImageThumbnailCacheKey(repaired));
  assert.equal(after.headers.Accept, "image/gif");
  assert.deepEqual(writes, [after.cacheKey]);
});

test("一括削除中は古いGIFの変換を待たず、完了後もディスクへ書き戻さない", async () => {
  const url = "https://example.invalid/photo.gif";
  const started = Promise.withResolvers();
  const conversion = Promise.withResolvers();
  let writes = 0;
  const api = createThumbnailApi(
    async () => null,
    () => {
      started.resolve();
      return conversion.promise;
    },
    {
      writeToCacheAsync: async () => {
        writes++;
      },
    },
  );
  const pending = api.getAnimatedImagePlaceholderSource(url);
  await started.promise;
  await api.invalidateImageCacheTasks();
  conversion.resolve(true);
  assert.equal(await pending, null);
  assert.equal(writes, 0);
  assert.ok(await api.getAnimatedImagePlaceholderSource(url));
  assert.equal(writes, 1);
});

test("一括削除はSDKに渡し終えた保存の完了を待つ", async () => {
  const write = Promise.withResolvers();
  const api = createThumbnailApi(assert.fail, assert.fail, { writeToCacheAsync: () => write.promise });
  const saving = api.saveImageCacheEntry("file:///a", "key", () => true);
  let cleared = false;
  const clearing = api.invalidateImageCacheTasks().then(() => {
    cleared = true;
  });
  await Promise.resolve();
  assert.equal(cleared, false);
  write.resolve();
  await Promise.all([saving, clearing]);
  assert.equal(cleared, true);
});
