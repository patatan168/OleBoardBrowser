/** ダウンロード境界だけを置換し、修復結果の採用・永続化・削除との競合を実経路で確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";
import { getAnimatedImageThumbnailCacheKey } from "./imageCacheSource.ts";

const tick = () => new Promise((resolve) => setImmediate(resolve));

function fixture(clearMemoryCache = async () => true, image = {}) {
  const downloads = [],
    writes = [],
    saved = [],
    removed = [];
  class File {
    constructor(_base, name) {
      this.uri = `file:///cache/${name}`;
    }
    delete() {
      removed.push(this.uri);
    }
  }
  const limits = { imageMb: 300, videoMb: 600, animatedOriginalMb: 400, videoThumbnailMb: 64 };
  const api = loadProjectModule(new URL("./mediaPreviewCache.native.ts", import.meta.url), {
    "@react-native-async-storage/async-storage": {
      getItem: async () => null,
      setItem: async (_key, value) => {
        saved.push(JSON.parse(value));
      },
    },
    "expo-file-system": { File, Paths: { cache: "file:///cache" } },
    "expo-image": {
      Image: {
        writeToCacheAsync: async (uri, key) => {
          writes.push({ uri, key });
        },
        clearMemoryCache,
        clearDiskCache: async () => true,
        ...image,
      },
    },
    "expo-video": { setVideoCacheSizeAsync: async () => {}, clearVideoCacheAsync: async () => {} },
    "react-native": { Platform: { OS: "android" } },
    "@/functions/media/mediaCacheRuntime": {
      loadActiveMediaCacheLimits: async () => limits,
      getActiveMediaCacheLimits: () => limits,
    },
    "@/functions/media/mediaRequestUrl": {
      getMediaImageSource: (url) => ({ uri: url, cacheKey: url, headers: { "X-Test": "preserved" } }),
    },
    "@/functions/media/downloadMediaFile": {
      downloadMediaFile: (uri, file, headers) =>
        new Promise((resolve) => {
          downloads.push({ uri, headers, finish: () => resolve(file) });
        }),
    },
    "@/functions/media/animatedImageOriginalDiskCache": { clearAnimatedImageOriginalDiskCache: async () => {} },
    "@/functions/media/videoThumbnailDiskCache": { clearVideoThumbnailDiskCache: async () => {} },
    "@/functions/media/mediaPreviewFailureMemory": { clearMediaPreviewFailures() {} },
    "@/functions/media/videoThumbnailMemory": {
      clearVideoThumbnailMemoryCache() {},
      releaseVideoThumbnailRuntimeMemory() {},
      waitForVideoThumbnailDiskWrites: async () => {},
    },
  });
  return { api, downloads, writes, saved, removed };
}

test("同じ画像の古い取得完了を破棄し、元URLとヘッダーを維持する", async () => {
  const f = fixture(),
    url = "https://example.invalid/image.png";
  const old = f.api.repairMediaPreviewCache(url),
    latest = f.api.repairMediaPreviewCache(url);
  await tick();
  f.downloads[1].finish();
  assert.equal(await latest, true);
  const key = f.api.getMediaPreviewImageSource(url).cacheKey;
  f.downloads[0].finish();
  assert.equal(await old, false);
  assert.equal(f.api.getMediaPreviewImageSource(url).cacheKey, key);
  assert.equal(f.writes.length, 1);
  assert.equal(f.downloads[0].uri, url);
  assert.deepEqual(f.downloads[0].headers, { "X-Test": "preserved" });
  assert.equal(f.removed.length, 2);
});

test("別画像の表示成功時にも、未表示の修復候補を保存しない", async () => {
  const f = fixture(),
    a = "https://example.invalid/a.png",
    b = "https://example.invalid/b.png";
  const first = f.api.repairMediaPreviewCache(a),
    second = f.api.repairMediaPreviewCache(b);
  await tick();
  f.downloads.forEach((d) => {
    d.finish();
  });
  await Promise.all([first, second]);
  f.api.rememberMediaPreviewCache(a, f.api.getMediaPreviewImageSource(a));
  await tick();
  assert.equal(f.saved.at(-1).length, 1);
  assert.equal(f.saved.at(-1)[0][0], a);
  f.api.rejectMediaPreviewCache(b, f.api.getMediaPreviewImageSource(b));
  assert.equal(f.api.getMediaPreviewImageSource(b).cacheKey, b);
});

test("一括削除の後に取得が完了しても、SDKへの書き込みや修復の復活を行わない", async () => {
  const f = fixture(),
    url = "https://example.invalid/image.png";
  const repair = f.api.repairMediaPreviewCache(url);
  await tick();
  await f.api.clearMediaPreviewCache();
  f.downloads[0].finish();
  assert.equal(await repair, false);
  assert.equal(f.writes.length, 0);
  assert.equal(f.api.getMediaPreviewImageSource(url).cacheKey, url);
  assert.equal(f.removed.length, 1);
  assert.deepEqual(f.saved.at(-1), []);
});

test("メモリ解放中に一括削除された修復キーは一時的にも公開せず、成功扱いにしない", async () => {
  const clearing = Promise.withResolvers();
  const f = fixture(() => clearing.promise);
  const url = "https://example.invalid/late.png";
  const repair = f.api.repairMediaPreviewCache(url);
  await tick();
  f.downloads[0].finish();
  await tick();
  assert.equal(f.writes.length, 1);
  assert.equal(f.api.getMediaPreviewImageSource(url).cacheKey, url);
  const deletion = f.api.clearMediaPreviewCache();
  await tick();
  clearing.resolve(true);
  await deletion;
  assert.equal(await repair, false);
  assert.equal(f.api.getMediaPreviewImageSource(url).cacheKey, url);
  assert.equal(f.removed.length, 1);
});

test("旧画像の表示成功や失敗は、同じURLの新しい修復候補を確定・破棄しない", async () => {
  const f = fixture();
  const url = "https://example.invalid/item.png";
  const before = f.api.getMediaPreviewImageSource(url);
  const repair = f.api.repairMediaPreviewCache(url);
  await tick();
  f.downloads[0].finish();
  await repair;
  const current = f.api.getMediaPreviewImageSource(url);
  f.api.rejectMediaPreviewCache(url, before);
  assert.equal(f.api.getMediaPreviewImageSource(url).cacheKey, current.cacheKey);
  f.api.rememberMediaPreviewCache(url, before);
  await tick();
  assert.equal(f.saved.length, 0);
  assert.equal(f.api.hasMediaPreviewCache(url), false);
  f.api.rememberMediaPreviewCache(url, current);
  await tick();
  assert.deepEqual(f.saved.at(-1), [[url, current.cacheKey]]);
});

test("ディスク照会中に修復された場合は古いファイルや確認結果を返さない", async () => {
  const read = Promise.withResolvers();
  const f = fixture(undefined, { getCachePathAsync: () => read.promise });
  const url = "https://example.invalid/miss.png";
  const cached = f.api.checkMediaPreviewCache(url);
  const path = f.api.getMediaPreviewCacheFileUri(url);
  const repair = f.api.repairMediaPreviewCache(url);
  await tick();
  f.downloads[0].finish();
  await repair;
  read.resolve("/old.png");
  assert.deepEqual(await Promise.all([cached, path]), [false, null]);
});

test("削除前のディスク照会は同じキーの新しい照会を上書きしない", async () => {
  const old = Promise.withResolvers(),
    fresh = Promise.withResolvers();
  let calls = 0;
  const f = fixture(undefined, { getCachePathAsync: () => (++calls === 1 ? old.promise : fresh.promise) });
  const url = "https://example.invalid/item.png";
  const first = f.api.getMediaPreviewCacheFileUri(url);
  await f.api.clearMediaPreviewCache();
  const second = f.api.checkMediaPreviewCache(url);
  old.resolve("/old.png");
  assert.equal(await first, null);
  fresh.resolve("/new.png");
  assert.equal(await second, true);
});

test("修復画像の保存中に一括削除したら、保存を待ってからディスクを消す", async () => {
  const write = Promise.withResolvers();
  const events = [];
  const f = fixture(undefined, {
    writeToCacheAsync: () => write.promise,
    clearDiskCache: async () => {
      events.push("delete");
      return true;
    },
  });
  const repair = f.api.repairMediaPreviewCache("https://example.invalid/item.png");
  await tick();
  f.downloads[0].finish();
  await tick();
  const clear = f.api.clearMediaPreviewCache();
  await tick();
  assert.deepEqual(events, []);
  write.resolve();
  await clear;
  assert.equal(await repair, false);
  assert.deepEqual(events, ["delete"]);
});

test("静止フレームの成功通知は生成元の修復キーが一致する場合だけ保存する", async () => {
  const f = fixture();
  const url = "https://example.invalid/item.gif";
  const repair = f.api.repairMediaPreviewCache(url);
  await tick();
  f.downloads[0].finish();
  await repair;
  const key = f.api.getMediaPreviewImageSource(url).cacheKey;
  const thumbnail = (original) => ({ uri: url, cacheKey: getAnimatedImageThumbnailCacheKey(original) });
  assert.equal(f.api.rememberMediaPreviewCache(url, thumbnail(url)), false);
  assert.equal(f.api.rememberMediaPreviewCache(url, thumbnail(key)), true);
  await tick();
  assert.deepEqual(f.saved.at(-1), [[url, key]]);
});

test("形式判定とキャッシュ確認で進行中のディスク照会を共有する", async () => {
  let reads = 0;
  const f = fixture(undefined, {
    getCachePathAsync: async () => {
      reads++;
      return "/local.gif";
    },
  });
  const url = "https://example.invalid/file.gif";
  const result = await Promise.all([f.api.getMediaPreviewCacheFileUri(url), f.api.checkMediaPreviewCache(url)]);
  assert.deepEqual(result, ["file:///local.gif", true]);
  assert.equal(reads, 1);
  assert.equal(f.api.hasMediaPreviewCache(url), true);
});
