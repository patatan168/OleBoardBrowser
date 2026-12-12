/** サムネイルの表示変更をまたぐ再取得の完了順を検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { componentFixture } from "../../../scripts/helpers/componentFixture.mjs";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";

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
    react: { ...ui.react, useLayoutEffect: ui.react.useEffect },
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
  repairs[0].resolve();
  await old;
  const refresh = render(200);
  assert.equal(refresh.refreshByUrl.get(media.url).refreshing, true);
  assert.equal(refresh.refreshByUrl.get(media.url).version, 0);
  assert.deepEqual(forget, []);
  await refresh.refreshThumbnail(media, () => assert.fail("修復を重複開始した"));
  assert.equal(repairs.length, 2);
  repairs[1].resolve();
  await next;
  assert.equal(render(200).refreshByUrl.get(media.url).refreshing, false);
  assert.equal(render(200).refreshByUrl.get(media.url).version, 1);
  assert.deepEqual(invalidated, ["preview"]);
  assert.deepEqual(forget, ["image", "preview"]);
});
