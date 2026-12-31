/** 補助キャッシュが保存された個別上限に従って古いファイルを整理することを確認する。 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as serial from "../common/serialTaskQueue.ts";
import * as imageCacheSource from "./imageCacheSource.ts";
import * as httpFailure from "./mediaHttpFailure.ts";

const cacheLimits = loadTypeScriptModule(new URL("./mediaCacheLimits.ts", import.meta.url), {
  "@/constants/mediaCachePolicy.json": JSON.parse(
    readFileSync(new URL("../../constants/mediaCachePolicy.json", import.meta.url), "utf8"),
  ),
});

import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";

const MB = 1024 * 1024;

/** 画像データを確保せずに、ファイルの容量と削除結果を観測する。 */
function filesystem(directoryName, existingSizes) {
  const directoryUri = `file:///cache/${directoryName}`;
  const entries = new Map(existingSizes.map((size, index) => [`${directoryUri}/old-${index}`, { size, time: index }]));
  class File {
    constructor(parent, name) {
      this.uri = name ? `${parent.uri}/${name}` : parent;
      this.name = this.uri.split("/").at(-1);
    }
    get exists() {
      return entries.has(this.uri);
    }
    get size() {
      return entries.get(this.uri)?.size ?? 0;
    }
    get modificationTime() {
      return entries.get(this.uri)?.time ?? 100;
    }
    delete() {
      entries.delete(this.uri);
    }
    async copy(target) {
      entries.set(target.uri, { size: this.size, time: 100 });
    }
    async move(target) {
      this.moveSync(target);
    }
    moveSync(target) {
      entries.set(target.uri, { size: this.size, time: 100 });
      this.delete();
      this.uri = target.uri;
    }
  }
  class Directory {
    constructor(_parent, name) {
      this.uri = `file:///cache/${name}`;
    }
    list() {
      return [...entries.keys()].filter((uri) => uri.startsWith(`${this.uri}/`)).map((uri) => new File(uri));
    }
    get exists() {
      return this.list().length > 0;
    }
    delete() {
      for (const file of this.list()) file.delete();
    }
    create() {}
  }
  return { File, Directory, Paths: { cache: "file:///cache" }, entries, directoryUri };
}

/** 原本取得の完了順と端末ファイルの実体を確認する。 */
function animatedCacheFixture(existingSizes, downloadFile = async () => false) {
  const fs = filesystem("animated-image-originals-v1", existingSizes);
  const api = loadTypeScriptModule(new URL("./animatedImageOriginalDiskCache.native.ts", import.meta.url), {
    "./imageCacheSource": imageCacheSource,
    "expo-file-system": fs,
    "@/functions/media/mediaCacheLimits": cacheLimits,
    "@/functions/media/mediaCacheOperations": loadTypeScriptModule(
      new URL("./mediaCacheOperations.ts", import.meta.url),
    ),
    "@/functions/media/diskCachePruning": loadTypeScriptModule(new URL("./diskCachePruning.ts", import.meta.url)),
    "@/functions/media/mediaCacheRuntime": { getActiveMediaCacheLimits: () => ({ animatedOriginalMb: 300 }) },
    "@/functions/media/mediaHttpFailure": httpFailure,
    "@/functions/media/androidAnimatedImageDownload": { downloadAnimatedImageFileHttp1: downloadFile },
    "@/functions/media/downloadMediaFile": {},
    "@/functions/media/mediaRequestUrl": { getMediaImageSource: (url) => url },
    "@/functions/thread/responseLayoutTestMediaRegistry": { getResponseLayoutTestMedia: () => null },
  });
  return { fs, api };
}

test("アニメ原本は既定値400MBではなく、設定した300MBを超えた古いファイルを削除する", () => {
  const { fs, api } = animatedCacheFixture([200 * MB]);
  const url = "https://example.invalid/animated.gif";
  const target = api.getAnimatedImageOriginalCacheTargetUri(url);
  fs.entries.set(target, { size: 200 * MB, time: 100 });
  assert.equal(api.getCachedAnimatedImageOriginalFileUri(url), target);
  assert.equal(fs.entries.has(`${fs.directoryUri}/old-0`), false);
  assert.equal(fs.entries.has(target), true);
});

test("ネイティブ取得が返したアニメ原本を一時ファイルの後始末で削除しない", async () => {
  const { fs, api } = animatedCacheFixture([], async (_url, path) => {
    fs.entries.set(path, { size: 100, time: 100 });
    return true;
  });
  const url = "https://example.invalid/animated.gif";
  const target = api.getAnimatedImageOriginalCacheTargetUri(url);
  assert.equal(await api.getAnimatedImageOriginalFileUri(url), target);
  assert.deepEqual([...fs.entries.keys()], [target]);
  assert.equal(api.getCachedAnimatedImageOriginalFileUri(url), target);
});

test("一括削除後は旧取得を再利用せず、旧完了が新しい取得の共有を解除しない", async () => {
  const completions = [];
  const { fs, api } = animatedCacheFixture(
    [],
    (_url, path) =>
      new Promise((resolve) => {
        completions.push(() => {
          fs.entries.set(path, { size: 100, time: 100 });
          resolve(true);
        });
      }),
  );
  const url = "https://example.invalid/animated.gif";
  const first = api.getAnimatedImageOriginalFileUri(url);
  await api.clearAnimatedImageOriginalDiskCache();
  const second = api.getAnimatedImageOriginalFileUri(url);
  assert.notEqual(first, second);
  completions[0]();
  assert.equal(await first, null);
  assert.equal(api.getAnimatedImageOriginalFileUri(url), second);
  completions[1]();
  const target = api.getAnimatedImageOriginalCacheTargetUri(url);
  assert.equal(await second, target);
  assert.deepEqual([...fs.entries.keys()], [target]);
});

/** 動画ごとのJPEG生成時刻を制御し、ディスク実装の無効化と容量整理を確認する。 */
function videoCacheFixture(existingSizes, beforeSave = async () => {}) {
  const fs = filesystem("video-thumbnails-v1", existingSizes);
  const api = loadTypeScriptModule(new URL("./videoThumbnailDiskCache.native.ts", import.meta.url), {
    "expo-file-system": fs,
    "@/functions/common/serialTaskQueue": serial,
    "@/functions/media/mediaCacheLimits": cacheLimits,
    "@/functions/media/mediaCacheOperations": loadTypeScriptModule(
      new URL("./mediaCacheOperations.ts", import.meta.url),
    ),
    "@/functions/media/diskCachePruning": loadTypeScriptModule(new URL("./diskCachePruning.ts", import.meta.url)),
    "expo-image": { Image: {} },
    "expo-image-manipulator": {
      SaveFormat: { JPEG: "jpeg" },
      ImageManipulator: {
        manipulate: ({ id, size = 40 * MB }) => ({
          renderAsync: async () => ({
            async saveAsync() {
              await beforeSave(id);
              const uri = `file:///temporary-${id}.jpg`;
              fs.entries.set(uri, { size, time: 100 });
              return { uri };
            },
            release() {},
          }),
          release() {},
        }),
      },
    },
    "@/functions/media/mediaCacheRuntime": { getActiveMediaCacheLimits: () => ({ videoThumbnailMb: 64 }) },
    "@/functions/media/videoThumbnailDiskCacheKey": { getVideoThumbnailDiskFileName: (key) => `${key}.jpg` },
  });
  return { api, fs };
}

test("動画サムネイルも固定の64MB上限で整理し、直近に保存したJPEGは残す", async () => {
  const { api, fs } = videoCacheFixture([40 * MB]);
  await api.writeVideoThumbnailDiskCache("latest", { id: "latest" });
  assert.equal(fs.entries.has(`${fs.directoryUri}/old-0`), false);
  assert.equal(fs.entries.has(`${fs.directoryUri}/latest.jpg`), true);
  assert.equal(fs.entries.has("file:///temporary-latest.jpg"), false);
});

for (const clearAll of [false, true]) {
  test(`${clearAll ? "一括削除" : "個別再取得"}前のJPEGの書き戻しを防ぎ、後続の保存を許可する`, async () => {
    const entered = Promise.withResolvers();
    const gate = Promise.withResolvers();
    const { api, fs } = videoCacheFixture([], async (id) => {
      if (id !== "old") return;
      entered.resolve();
      await gate.promise;
    });
    const old = api.writeVideoThumbnailDiskCache("selected", { id: "old", size: 1 });
    await entered.promise;
    const other = api.writeVideoThumbnailDiskCache("other", { id: "other", size: 2 });
    const cleared = clearAll ? api.clearVideoThumbnailDiskCache() : api.invalidateVideoThumbnailDiskCache("selected");
    gate.resolve();
    await Promise.all([old, other, cleared]);
    assert.equal(api.hasVideoThumbnailDiskCache("selected"), false);
    assert.equal(api.hasVideoThumbnailDiskCache("other"), !clearAll);
    await api.writeVideoThumbnailDiskCache("selected", { id: "new", size: 3 });
    assert.equal(fs.entries.get(`${fs.directoryUri}/selected.jpg`).size, 3);
    assert.equal(fs.entries.has("file:///temporary-old.jpg"), false);
  });
}

test("アニメ原本の410は別の通信方式へ切り替えずサムネイル生成元へ返す", async () => {
  const { api } = animatedCacheFixture([], async () => {
    throw new Error("HTTP 410");
  });
  await assert.rejects(api.getAnimatedImageOriginalFileUri("https://example.invalid/gone.gif"), /HTTP 410/);
});
