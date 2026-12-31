/** 画像・動画の容量設定と一括削除が、既存の再生を壊さず共通処理から呼ばれることを確認する。 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import { createSerialTaskQueue } from "../common/serialTaskQueue.ts";
import { createSharedInitialization } from "../common/sharedInitialization.ts";
import * as imageCacheSource from "./imageCacheSource.ts";
import { createMediaPreviewCacheState } from "./mediaPreviewCacheState.ts";

const policy = JSON.parse(readFileSync(new URL("../../constants/mediaCachePolicy.json", import.meta.url), "utf8"));
const defaults = Object.fromEntries(Object.entries(policy.caches).map(([key, spec]) => [key, spec.defaultMb]));

function fixture({
  platform = "android",
  clearVideoError,
  setVideoCacheSizeAsync,
  clearImageResult = true,
  clearOriginalError,
  limits = defaults,
} = {}) {
  const calls = [];
  const module = loadTypeScriptModule(new URL("./mediaPreviewCache.native.ts", import.meta.url), {
    "@/functions/common/sharedInitialization": { createSharedInitialization },
    "@/functions/common/serialTaskQueue": { createSerialTaskQueue },
    "@react-native-async-storage/async-storage": {
      getItem: async () => null,
      setItem: async () => calls.push("save-keys"),
    },
    "./imageCacheSource": imageCacheSource,
    "./imageCacheTasks": { invalidateImageCacheTasks: async () => calls.push("cancel-frames") },
    "expo-file-system": { File: class {}, Paths: {} },
    "expo-image": {
      Image: {
        configureCache: (options) => calls.push(["image-capacity", options]),
        clearDiskCache: async () => {
          calls.push("clear-images");
          return clearImageResult;
        },
        clearMemoryCache: async () => true,
      },
    },
    "expo-video": {
      setVideoCacheSizeAsync: setVideoCacheSizeAsync ?? (async (bytes) => calls.push(["video-capacity", bytes])),
      clearVideoCacheAsync: async () => {
        calls.push("clear-videos");
        if (clearVideoError) throw clearVideoError;
      },
    },
    "react-native": { Platform: { OS: platform } },
    "@/functions/media/mediaPreviewCacheState": { createMediaPreviewCacheState },
    "@/functions/media/mediaCacheOperations": loadTypeScriptModule(
      new URL("./mediaCacheOperations.ts", import.meta.url),
    ),
    "@/functions/media/mediaCacheRuntime": {
      loadActiveMediaCacheLimits: async () => limits,
      getActiveMediaCacheLimits: () => limits,
    },
    "@/functions/media/animatedImageOriginalDiskCache": {
      clearAnimatedImageOriginalDiskCache: async () => {
        calls.push("clear-animated");
        if (clearOriginalError) throw clearOriginalError;
      },
    },
    "@/functions/media/downloadMediaFile": {},
    "@/functions/media/animatedImageFormatCache": { invalidateAnimatedImageFormats: () => calls.push("clear-formats") },
    "@/functions/media/mediaPreviewFailureMemory": { clearMediaPreviewFailures: () => {} },
    "@/functions/media/mediaRequestUrl": {},
    "@/functions/media/videoThumbnailDiskCache": {
      clearVideoThumbnailDiskCache: async () => calls.push("clear-thumbnails"),
    },
    "@/functions/media/videoThumbnailMemory": {
      clearVideoThumbnailMemoryCache: () => {},
      releaseVideoThumbnailRuntimeMemory: () => {},
      waitForVideoThumbnailDiskWrites: async () => {},
    },
  });
  return { ...module, calls };
}

test("同時初期化でも動画上限600MBを一度だけ設定する", async () => {
  const api = fixture();
  await Promise.all([api.configureMediaPreviewCache(), api.configureMediaPreviewCache()]);
  assert.deepEqual(
    api.calls.filter((c) => Array.isArray(c) && c[0] === "video-capacity"),
    [["video-capacity", 600 * 1024 * 1024]],
  );
  const info = await api.getMediaPreviewCacheInfo();
  assert.equal(info.limits.imageMb, 300);
  assert.equal(info.limits.videoMb, 600);
  assert.equal(info.limits.animatedOriginalMb + info.limits.videoThumbnailMb, 464);
});

test("iOSの画像上限も共有設定の300MBを使う", async () => {
  const api = fixture({ platform: "ios" });
  await api.configureMediaPreviewCache();
  assert.equal(api.calls.find((c) => c[0] === "image-capacity")[1].maxDiskSize, 300 * 1024 * 1024);
});

test("保存済みの個別容量を動画・iOS画像に適用し、補助容量も個別に返す", async () => {
  const limits = { imageMb: 250, videoMb: 850, animatedOriginalMb: 300, videoThumbnailMb: 64 };
  const api = fixture({ platform: "ios", limits });
  const info = await api.getMediaPreviewCacheInfo();
  assert.deepEqual(
    api.calls.find((c) => c[0] === "video-capacity"),
    ["video-capacity", 850 * 1024 * 1024],
  );
  assert.equal(api.calls.find((c) => c[0] === "image-capacity")[1].maxDiskSize, 250 * 1024 * 1024);
  assert.equal(info.limits.animatedOriginalMb + info.limits.videoThumbnailMb, 364);
  assert.deepEqual(info.limits, limits);
});

test("一括削除は動画本体・画像・アニメ原本・動画サムネイルをすべて削除する", async () => {
  const api = fixture();
  await api.clearMediaPreviewCache();
  for (const call of [
    "cancel-frames",
    "clear-formats",
    "clear-videos",
    "clear-images",
    "clear-animated",
    "clear-thumbnails",
  ])
    assert.ok(api.calls.includes(call));
  assert.ok(api.calls.indexOf("clear-videos") < api.calls.indexOf("clear-images"));
});

test("再生中などで動画を削除できない場合は、画像も消さず失敗を通知する", async () => {
  const failure = new Error("Cannot clear cache while there are active players");
  const api = fixture({ clearVideoError: failure });
  await assert.rejects(api.clearMediaPreviewCache(), failure);
  assert.equal(api.calls.includes("clear-images"), false);
  assert.equal(api.calls.includes("clear-animated"), false);
});

test("SDKがfalseを返す場合も削除成功にせず、他のキャッシュは整理する", async () => {
  const api = fixture({ clearImageResult: false, clearOriginalError: new Error("busy file") });
  await assert.rejects(api.clearMediaPreviewCache(), (error) => {
    assert.match(error.message, /アニメーション原本.*画像/);
    return true;
  });
  assert.ok(api.calls.includes("clear-thumbnails"));
});

test("動画容量の設定失敗後に再初期化し、後続のキャッシュ操作を継続できる", async () => {
  let attempts = 0;
  const api = fixture({
    async setVideoCacheSizeAsync() {
      if (++attempts === 1) throw Error("busy");
    },
  });
  await assert.rejects(api.configureMediaPreviewCache(), /busy/);
  await Promise.all([api.getMediaPreviewCacheInfo(), api.configureMediaPreviewCache()]);
  await api.clearMediaPreviewCache();
  assert.equal(attempts, 2);
});
