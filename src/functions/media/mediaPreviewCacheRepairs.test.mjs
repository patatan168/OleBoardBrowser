/** ダウンロード境界だけを置換し、修復結果の採用・永続化・削除との競合を実経路で確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

const tick = () => new Promise((resolve) => setImmediate(resolve));

function fixture() {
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
        clearMemoryCache: async () => true,
        clearDiskCache: async () => true,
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
  await latest;
  const key = f.api.getMediaPreviewImageSource(url).cacheKey;
  f.downloads[0].finish();
  await old;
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
  f.api.rememberMediaPreviewCache(a);
  await tick();
  assert.equal(f.saved.at(-1).length, 1);
  assert.equal(f.saved.at(-1)[0][0], a);
  f.api.rejectMediaPreviewCache(b);
  assert.equal(f.api.getMediaPreviewImageSource(b).cacheKey, b);
});

test("一括削除の後に取得が完了しても、SDKへの書き込みや修復の復活を行わない", async () => {
  const f = fixture(),
    url = "https://example.invalid/image.png";
  const repair = f.api.repairMediaPreviewCache(url);
  await tick();
  await f.api.clearMediaPreviewCache();
  f.downloads[0].finish();
  await repair;
  assert.equal(f.writes.length, 0);
  assert.equal(f.api.getMediaPreviewImageSource(url).cacheKey, url);
  assert.equal(f.removed.length, 1);
  assert.deepEqual(f.saved.at(-1), []);
});
