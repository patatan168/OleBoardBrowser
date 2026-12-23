/** サムネイルの表示変更をまたぐ再取得の完了順を検証する。 */

import assert from "node:assert/strict";
import test from "node:test";
import { componentFixture } from "../../../scripts/helpers/componentFixture.mjs";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import * as httpFailure from "../../functions/media/mediaHttpFailure.ts";
import { ThreadPreviewRequests } from "./ThreadPreviewRequests.ts";

/** 実際のHookを表示幅の異なる描画へつなぐ。 */
function ThumbnailRefresh({ useMediaThumbnailRefresh, mediaLinks, width, policy, invalidate }) {
  return useMediaThumbnailRefresh(mediaLinks, width, policy, invalidate);
}

test("表示幅の変更前に始まった修復の完了は同じURLの新しい再取得を解除しない", async () => {
  const ui = componentFixture();
  const media = { url: "image", previewUrl: "preview", previewType: "image" };
  const mediaLinks = [media];
  const policy = {};
  const repairs = [];
  const invalidated = [];
  const forget = [];
  const { useMediaThumbnailRefresh } = loadTypeScriptModule(new URL("./useMediaThumbnailRefresh.ts", import.meta.url), {
    react: { ...ui.react, useLayoutEffect: ui.react.useEffect, useSyncExternalStore: (_, read) => read() },
    "./ThreadPreviewRequests": { ThreadPreviewRequests },
    "@/functions/media/mediaHttpFailure": httpFailure,
    "@/functions/media/imgurAlbum": {},
    "@/functions/media/mediaImageSizeProbe": { assertMediaImageSizeAllowed: async () => {} },
    "@/functions/media/mediaPreviewCache": {
      repairMediaPreviewCache() {
        const repair = Promise.withResolvers();
        repairs.push(repair);
        return repair.promise;
      },
    },
    "@/functions/media/mediaPreviewFailureMemory": { forgetMediaPreviewFailure: (url) => forget.push(url) },
    "@/functions/media/videoThumbnailMemory": {},
  });
  const invalidate = (url) => invalidated.push(url);
  const render = (width) =>
    ui.render(ThumbnailRefresh, { useMediaThumbnailRefresh, mediaLinks, width, policy, invalidate });

  const old = render(100).refreshThumbnail(media, () => {});
  await new Promise(setImmediate);
  assert.equal(repairs.length, 1);
  const next = render(200).refreshThumbnail(media, () => {});
  await new Promise(setImmediate);
  assert.equal(repairs.length, 2);
  repairs[0].resolve(true);
  await old;
  const refresh = render(200);
  assert.equal(refresh.refreshByUrl.get(media.url).refreshing, true);
  assert.equal(refresh.refreshByUrl.get(media.url).version, 0);
  assert.deepEqual(forget, []);
  await refresh.refreshThumbnail(media, () => assert.fail("修復を重複開始した"));
  assert.equal(repairs.length, 2);
  repairs[1].resolve(true);
  await next;
  assert.equal(render(200).refreshByUrl.get(media.url).refreshing, false);
  assert.equal(render(200).refreshByUrl.get(media.url).version, 1);
  assert.deepEqual(invalidated, ["preview"]);
  assert.deepEqual(forget, ["image", "preview"]);
});

test("GETでサイズ判定できる場合はHEADを省き、失敗時の再マウントを防いで次の長押しを受け付ける", async () => {
  const ui = componentFixture();
  const media = { url: "image", previewUrl: "preview", previewType: "image" };
  const mediaLinks = [media];
  const policy = { maximumBytes: 1024, allowUnknownSize: false };
  const calls = [];
  const forgotten = [];
  const { useMediaThumbnailRefresh } = loadTypeScriptModule(new URL("./useMediaThumbnailRefresh.ts", import.meta.url), {
    react: { ...ui.react, useLayoutEffect: ui.react.useEffect, useSyncExternalStore: (_, read) => read() },
    "./ThreadPreviewRequests": { ThreadPreviewRequests },
    "@/functions/media/mediaHttpFailure": httpFailure,
    "@/functions/media/imgurAlbum": {},
    "@/functions/media/mediaImageSizeProbe": { assertMediaImageSizeAllowed: () => calls.push("HEAD") },
    "@/functions/media/mediaPreviewCache": {
      checksPreviewSizeOnDownload: true,
      async repairMediaPreviewCache(url, limits) {
        calls.push([url, limits]);
        if (calls.length === 1) throw new Error("HTTP 503");
        return calls.length > 2;
      },
    },
    "@/functions/media/mediaPreviewFailureMemory": {
      rememberMediaPreviewFailure: (url, missing) => assert.deepEqual([url, missing], ["preview", true]),
      forgetMediaPreviewFailure: (url) => forgotten.push(url),
    },
    "@/functions/media/videoThumbnailMemory": {},
  });
  const render = () =>
    ui.render(ThumbnailRefresh, { useMediaThumbnailRefresh, mediaLinks, width: 120, policy, invalidate: () => {} });
  await render().refreshThumbnail(media, () => {});
  assert.deepEqual(calls, [["preview", policy]]);
  assert.equal(render().refreshByUrl.get(media.url).refreshing, false);
  assert.equal(render().refreshByUrl.get(media.url).version, 0);
  assert.deepEqual(forgotten, []);
  await render().refreshThumbnail(media, () => {});
  assert.equal(calls.length, 2);
  assert.deepEqual(forgotten, []);
  assert.deepEqual(render().refreshByUrl.get(media.url), { refreshing: false, version: 0 });
  await render().refreshThumbnail(media, () => {});
  assert.equal(render().refreshByUrl.get(media.url).version, 1);
  assert.deepEqual(forgotten, ["image", "preview"]);
});
