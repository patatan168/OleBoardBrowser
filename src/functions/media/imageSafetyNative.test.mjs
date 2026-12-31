import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import * as cache from "./imageCacheSource.ts";

/** ファイル取得とネイティブ推論を置き換え、渡したフレームを記録する。 */
function createInspector() {
  const paths = [];
  const files = new Map([
    ["v", "file:///first.jpg"],
    ["mid", "file:///mid.jpg"],
    ["late", "file:///late.jpg"],
  ]);
  const api = loadTypeScriptModule(new URL("./imageSafetyNative.ts", import.meta.url), {
    expo: {
      requireOptionalNativeModule: () => ({
        inspect: (items) => {
          paths.push(Array.from(items));
          return "ok";
        },
      }),
    },
    "expo-image": { Image: { getCachePathAsync: (key) => files.get(key) } },
    "./imageCacheSource": cache,
    "./mediaRequestUrl": { getMediaRequestUrl: (u) => u },
    "./videoThumbnailDiskCache": { videoFrameUri: (key) => files.get(key) },
    "./videoThumbnailMemory": {
      getVideoThumbnailCacheKey: (k) => k,
      videoSampleKeys: () => ["mid", "late"],
      waitForVideoThumbnailDiskWrites: async () => {},
    },
  });
  return { paths, files, inspect: api.inspectThumbnail };
}

test("動画の判定は3枚を時系列順に送り、一部がないときは安全扱いしない", async () => {
  const { paths, files, inspect } = createInspector();
  const controller = new AbortController();
  assert.equal(await inspect("v", "v", controller.signal, true), "ok");
  files.delete("mid");
  assert.equal(await inspect("v", "v", controller.signal, true), null);
  assert.deepEqual(paths, [["/first.jpg", "/mid.jpg", "/late.jpg"]]);
});

test("アニメの修復済み原本キーを保持し、静止画しかない場合や中止時は推論しない", async () => {
  const { paths, files, inspect } = createInspector();
  const controller = new AbortController();
  const original = "animation#repaired";
  const source = { cacheKey: cache.getAnimatedImageThumbnailCacheKey(original) };
  files.set(source.cacheKey, "/first.png");
  assert.equal(await inspect(source, "animation", controller.signal), null);
  files.set(original, "/full.gif");
  assert.equal(await inspect(source, "animation", controller.signal), "ok");
  controller.abort();
  assert.equal(await inspect(source, "animation", controller.signal), null);
  assert.deepEqual(paths, [["/full.gif"]]);
});
