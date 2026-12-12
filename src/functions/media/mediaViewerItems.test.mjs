/** 通常メディアとアルバムをまたぐビューアー一覧と開始位置を検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";

const image = (url) => ({ url, previewUrl: url, type: "image", previewType: "image", openInApp: true });
const album = { ...image("album"), openInApp: false, previewResolver: "imgurAlbum" };
const direct = image("direct");
const video = { ...image("video"), type: "video", previewType: "video" };
const external = { ...image("youtube"), openInApp: false };
const setup = (resolve = async () => [image("one"), image("two")]) =>
  loadTypeScriptModule(new URL("./mediaViewerItems.ts", import.meta.url), {
    "./imgurAlbum": { loadImgurAlbumMedia: resolve },
  });

test("アルバム内から同じレスの次の画像・動画へ進める一覧にする", async () => {
  const result = await setup().resolveMediaViewerItems([direct, album, external, video], 1);
  assert.deepEqual(
    Array.from(result.mediaItems, (item) => item.previewUrl),
    ["direct", "one", "two", "video"],
  );
  assert.equal(result.initialIndex, 1);
  assert.equal(result.mediaItems[1].sourceUrl, "album");
});

test("通常画像からもアルバムを前後に移動でき、タップした位置から開く", async () => {
  const result = await setup().resolveMediaViewerItems([album, direct, video], 1);
  assert.equal(result.initialIndex, 2);
  assert.equal(result.mediaItems[result.initialIndex].url, "direct");
});

test("失敗した別アルバムは他画像を妨げず、選択アルバム失敗時は別画像を勝手に開かない", async () => {
  const api = setup(async () => []);
  assert.equal((await api.resolveMediaViewerItems([album, direct], 1)).initialIndex, 0);
  assert.equal(await api.resolveMediaViewerItems([album, direct], 0), null);
});

test("重複URLでもタップした出現位置を保持する", async () => {
  const result = await setup().resolveMediaViewerItems([direct, album, direct], 2);
  assert.equal(result.initialIndex, 3);
});
