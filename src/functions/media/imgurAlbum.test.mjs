/** アルバム全件の抽出と、プレビューとの取得共有を検証する。 */

import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import * as httpFailure from "./mediaHttpFailure.ts";
import * as memory from "./mediaPreviewFailureMemory.ts";
import { classifyMediaUrl } from "./mediaUrl.ts";

const albumUrl = "https://imgur.com/a/abcde";
const urls = ["https://i.imgur.com/first.png", "https://i.imgur.com/second.gif", "https://i.imgur.com/third.mp4"];
const htmlFor = (media, extra = {}) =>
  `<script>window.postDataJSON=${JSON.stringify(JSON.stringify({ id: "abcde", media, ...extra }))};</script>`;
const load = (
  fetch = async () => {
    throw new Error("offline");
  },
  os = "android",
) =>
  loadProjectModule(
    new URL("./imgurAlbum.ts", import.meta.url),
    {
      "@/functions/media/mediaHttpFailure": httpFailure,
      "@/functions/media/mediaPreviewFailureMemory": memory,
      "react-native": { Platform: { OS: os } },
    },
    { URL, fetch },
  );

test("表紙・アバター・関連画像を混ぜず、本文の画像と動画を順に取得する", () => {
  const api = load();
  const html = htmlFor(
    urls.map((url) => ({ url })),
    { cover: { url: urls[2] }, account: { avatar_url: "https://i.imgur.com/avatar.png" } },
  );
  const items = api.extractImgurAlbumMedia(html, "abcde");
  assert.deepEqual(
    Array.from(items, (item) => item.previewUrl),
    urls,
  );
  assert.deepEqual(
    Array.from(items, (item) => item.type),
    ["image", "image", "video"],
  );
  assert.ok(items.every((item) => item.openInApp));
});

test("実ページにあるJavaScript文字列のアポストロフィ・Unicodeエスケープを復元する", () => {
  const html = htmlFor([{ url: urls[0], description: "I'm here" }])
    .replace("I'm", "I\\'m")
    .replace("https:", "https\\u003A");
  assert.equal(load().extractImgurAlbumMedia(html, "abcde")[0].previewUrl, urls[0]);
});

test("不正URL・別投稿・重複を除外する", () => {
  const api = load();
  const html = htmlFor([
    { url: urls[0] },
    { url: urls[0] },
    { url: "https://i.imgur.com.evil.test/a.png" },
    { url: "javascript:alert(1)" },
    { url: "https://i.imgur.com/a.html" },
  ]);
  assert.equal(api.extractImgurAlbumMedia(html, "abcde").length, 1);
  assert.equal(api.extractImgurAlbumMedia(html, "other").length, 0);
});

test("埋込一覧のないHTMLでも従来のOG画像を表示できる", () => {
  const api = load();
  const html = '<meta property="og:image" content="https://i.imgur.com/first.png?x=1&amp;y=2">';
  assert.equal(api.extractImgurAlbumMedia(html)[0].previewUrl, "https://i.imgur.com/first.png?x=1&y=2");
  assert.equal(api.extractImgurAlbumPreviewUrl(html), "https://i.imgur.com/first.png?x=1&y=2");
});

test("サムネイルとビューアーは正規化した同じアルバム取得を共有する", async () => {
  const requests = [];
  const api = load(async (url) => {
    requests.push(url);
    return { ok: true, text: async () => htmlFor(urls.map((url) => ({ url }))) };
  });
  const [preview, items] = await Promise.all([
    api.loadImgurAlbumPreviewUrl("http://m.imgur.com/a/abcde.png"),
    api.loadImgurAlbumMedia(albumUrl),
  ]);
  assert.equal(preview, urls[0]);
  assert.equal(items.length, 3);
  assert.deepEqual(requests, [albumUrl]);
});

test("HTTP 429直後の1回だけの再取得をサムネイルとビューアーで共有する", async () => {
  const requests = [];
  const api = load(async (url, options) => {
    assert.equal(url, `/proxy?url=${encodeURIComponent(albumUrl)}`);
    requests.push(options.cache);
    if (requests.length === 1) return new Response(null, { status: 429 });
    return new Response(htmlFor([{ url: urls[0] }]));
  }, "web");
  const [preview, items] = await Promise.all([
    api.loadImgurAlbumPreviewUrl(albumUrl),
    api.loadImgurAlbumMedia(albumUrl),
  ]);
  assert.equal(preview, urls[0]);
  assert.equal(items.length, 1);
  assert.equal(await api.loadImgurAlbumPreviewUrl(albumUrl), urls[0]);
  assert.equal((await api.loadImgurAlbumMedia("https://evil.test/a/abcde")).length, 0);
  assert.deepEqual(requests, [undefined, "reload"]);
});

test("2回失敗したら終了し、同じアルバムを開き直したときに再取得できる", async () => {
  let count = 0;
  const api = load(async () => {
    count += 1;
    if (count === 1) throw new Error("offline");
    if (count === 2) return new Response(null, { status: 429 });
    return new Response(htmlFor([{ url: urls[0] }]));
  });
  assert.equal(await api.loadImgurAlbumPreviewUrl(albumUrl), null);
  assert.equal(count, 2);
  assert.equal(await api.loadImgurAlbumPreviewUrl(albumUrl), urls[0]);
  assert.equal(count, 3);
});

test("動画だけのアルバムでも静止画サムネイルと動画一覧を別々に保持する", async () => {
  const previewUrl = "https://i.imgur.com/cover.jpg";
  const html = `<meta property="og:image" content="${previewUrl}">${htmlFor([{ url: urls[2] }])}`;
  const api = load(async () => ({ ok: true, text: async () => html }));
  assert.equal(await api.loadImgurAlbumPreviewUrl(albumUrl), previewUrl);
  const items = await api.loadImgurAlbumMedia(albumUrl);
  assert.equal(items.length, 1);
  assert.equal(items[0].previewUrl, urls[2]);
  assert.equal(items[0].type, "video");
});

for (const os of ["android", "web"]) {
  test(`${os}: 拡張子を誤って付けたアルバムを正規URLで取得し、表紙ではなく本編動画を開く`, async () => {
    const requests = [];
    const videoUrl = "https://i.imgur.com/tvUdgMg.mp4";
    const previewUrl = "https://i.imgur.com/tvUdgMg.jpg?fbplay";
    const html = `<meta property="og:image" content="${previewUrl}"><meta property="og:video" content="${videoUrl}"><meta property="og:video:secure_url" content="${videoUrl}">`;
    const api = load(async (url) => {
      requests.push(url);
      return { ok: true, text: async () => html };
    }, os);
    const viewer = loadTypeScriptModule(new URL("./mediaViewerItems.ts", import.meta.url), {
      "./imgurAlbum": api,
    });
    for (const suffix of [".mp4", ".webm", ".png", ".jpeg", ".gifv"]) {
      const input = `https://imgur.com/a/7MTtbCN${suffix}?share=1#image`;
      const media = classifyMediaUrl(input);
      assert.equal(media.previewResolver, "imgurAlbum");
      const [preview, selection] = await Promise.all([
        api.loadImgurAlbumPreviewUrl(input),
        viewer.resolveMediaViewerItems([media], 0),
      ]);
      assert.equal(preview, previewUrl);
      assert.equal(selection.initialIndex, 0);
      assert.equal(selection.mediaItems.length, 1);
      assert.equal(selection.mediaItems[0].url, videoUrl);
      assert.equal(selection.mediaItems[0].type, "video");
      assert.equal(selection.mediaItems[0].openInApp, true);
      assert.equal(selection.mediaItems[0].sourceUrl, input);
    }
    const canonical = "https://imgur.com/a/7MTtbCN";
    assert.deepEqual(requests, [os === "web" ? `/proxy?url=${encodeURIComponent(canonical)}` : canonical]);
  });
}

test("埋込一覧がないアルバムのOG動画・配信URLだけを許可し、画像や別ホストを動画と推測しない", () => {
  const api = load();
  for (const property of ["og:video:secure_url", "og:video", "twitter:player:stream"]) {
    const items = api.extractImgurAlbumMedia(`<meta property="${property}" content="${urls[2]}">`);
    assert.equal(items.length, 1);
    assert.equal(items[0].url, urls[2]);
    assert.equal(items[0].type, "video");
  }
  for (const url of [
    "https://i.imgur.com.evil.test/video.mp4",
    "https://u:p@i.imgur.com/video.mp4",
    "https://i.imgur.com:444/video.mp4",
    "javascript:alert(1)",
    urls[0],
  ]) {
    const html = `<meta property="og:video" content="${url}"><meta property="og:image" content="${urls[0]}">`;
    assert.equal(api.extractImgurAlbumMedia(html)[0].url, urls[0]);
    assert.equal(api.extractImgurAlbumMedia(html)[0].type, "image");
  }
});

test("本文一覧がある場合はOG動画で置き換えず、空の一覧や別アルバムを推測で補わない", () => {
  const api = load();
  const video = `<meta property="og:video" content="${urls[2]}">`;
  const html = `${htmlFor([{ url: urls[0] }, { url: urls[1] }])}${video}`;
  assert.deepEqual(
    Array.from(api.extractImgurAlbumMedia(html, "abcde"), (item) => item.url),
    urls.slice(0, 2),
  );
  assert.equal(api.extractImgurAlbumMedia(html, "other").length, 0);
  assert.equal(api.extractImgurAlbumMedia(`${htmlFor([])}${video}`, "abcde").length, 0);
});

test("アルバムの404・410・503では再送せず、一時的な失敗で記録を上書きしない", async () => {
  for (const status of [404, 410, 503]) {
    let calls = 0;
    const api = load(async () => {
      calls++;
      return new Response(null, { status, headers: { "Retry-After": "0" } });
    });
    assert.equal(await api.loadImgurAlbumPreviewUrl(albumUrl), null);
    assert.equal(calls, 1);
    memory.rememberMediaPreviewFailure(albumUrl);
    assert.equal(memory.isMediaAutoRetryBlocked(albumUrl), true);
    memory.forgetMediaPreviewFailure(albumUrl);
    assert.equal(memory.hasMediaPreviewFailure(albumUrl), false);
  }
});

test("Imgurの429はRetry-Afterを待たずに再取得し、2回目の応答が失敗しても3回目を送らない", async () => {
  for (const next of [200, 429, 502]) {
    const requests = [];
    const api = load(async (_url, options) => {
      requests.push(options.cache);
      if (requests.length === 1 || next === 429)
        return new Response(null, { status: 429, headers: { "Retry-After": "60" } });
      return new Response(htmlFor([{ url: urls[0] }]), { status: next });
    });
    const [preview, items] = await Promise.all([
      api.loadImgurAlbumPreviewUrl(albumUrl),
      api.loadImgurAlbumMedia(albumUrl),
    ]);
    assert.deepEqual(requests, [undefined, "reload"]);
    assert.equal(preview, next === 200 ? urls[0] : null);
    assert.equal(items.length, next === 200 ? 1 : 0);
    memory.forgetMediaPreviewFailure(albumUrl);
  }
});
