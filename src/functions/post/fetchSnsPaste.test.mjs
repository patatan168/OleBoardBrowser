/** SNS貼付の取得入口を、実サービスへ通信せずWeb/Androidの両経路で検証する。 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as reader from "../common/readResponseBytes.ts";
import * as html from "./snsPasteHtml.ts";
import * as metadata from "./snsPasteMetadata.ts";
import * as urls from "./snsPasteUrl.ts";

const code = ts.transpileModule(readFileSync(new URL("./fetchSnsPaste.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

/** 通信とタイマーを差し替え、実際の公開取得関数を呼ぶ。 */
function setup(os, upstream, timers = {}) {
  const exports = {};
  const requests = [];
  runInNewContext(code, {
    exports,
    URL,
    AbortController,
    setTimeout,
    clearTimeout,
    ...timers,
    require: (name) => {
      if (name === "@/functions/common/readResponseBytes") return reader;
      if (name === "react-native") return { Platform: { OS: os } };
      if (name.endsWith("/snsPasteHtml")) return html;
      if (name.endsWith("/snsPasteMetadata")) return metadata;
      if (name.endsWith("/snsPasteUrl")) return urls;
      if (name.endsWith("/fetchXPostPaste"))
        return {
          fetchXPostForPaste: async (value) => `既存のX形式 ${value}\nhttps://example.test/article?id=1&utm_source=x`,
        };
      throw new Error(name);
    },
    fetch: async (request, options) => {
      assert.equal(request.startsWith("/proxy?"), os === "web");
      const url = os === "web" ? new URL(request, "https://local").searchParams.get("url") : request;
      requests.push(url);
      assert.equal(options.redirect, os === "web" ? "follow" : "manual");
      assert.ok(options.signal);
      return upstream(url, options);
    },
  });
  return { paste: exports.fetchSnsForPaste, requests };
}

for (const os of ["android", "web"]) {
  test(`${os}: TikTokのoEmbedにタイトルがなければ対象の公開投稿データを読み、画像の不要クエリを省く`, async () => {
    const canonical = "https://www.tiktok.com/@fixture/video/123";
    const image = "https://p16-common-sign.tiktokcdn.com/tos-maliva-p-0068/cover~tplv-tiktokx-origin.image";
    const { paste, requests } = setup(os, async (url) => {
      if (new URL(url).pathname === "/oembed") return Response.json({ type: "video", embed_product_id: "123" });
      assert.equal(url, canonical);
      const data = {
        __DEFAULT_SCOPE__: {
          "webapp.video-detail": {
            statusCode: 0,
            itemInfo: {
              itemStruct: {
                id: "123",
                desc: "架空の動画",
                video: { cover: `${image}?dr=1&x-expires=123&x-signature=a%2Fb%3D&t=2&ps=3&shp=4&shcp=5&idc=my2` },
              },
            },
          },
        },
      };
      return new Response(
        `<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">${JSON.stringify(data)}</script>`,
      );
    });
    assert.equal(await paste(canonical), `架空の動画\n${canonical} ${image}?x-expires=123&x-signature=a%2Fb%3D`);
    assert.equal(requests.length, 2);
  });

  test(`${os}: YouTubeのOG/公式oEmbedのサムネイルクエリを最終貼付から省く`, async () => {
    for (const oembed of [false, true]) {
      const thumbnail = "https://i.ytimg.com/vi/AbCdEf123_-/hqdefault.jpg?v=6911ace0&sqp=resize&rs=signature";
      const { paste, requests } = setup(os, async (url) => {
        if (new URL(url).pathname === "/oembed")
          return Response.json({ title: "架空の動画", thumbnail_url: thumbnail });
        return new Response(
          oembed
            ? "<html></html>"
            : `<meta property="og:title" content="架空の動画"><meta property="og:image" content="${thumbnail.replaceAll("&", "&amp;")}">`,
        );
      });
      assert.equal(
        await paste("https://www.youtube.com/watch?v=AbCdEf123_-&si=share"),
        "架空の動画\nhttps://youtu.be/AbCdEf123_- https://i.ytimg.com/vi/AbCdEf123_-/hqdefault.jpg",
      );
      assert.equal(requests[0], "https://www.youtube.com/watch?v=AbCdEf123_-");
      assert.equal(requests.length, oembed ? 2 : 1);
    }
  });

  test(`${os}: YouTube・ニコニコ・Twitchの公開動画を同じ2行形式へ変換する`, async () => {
    for (const [url, pasteUrl] of [
      ["https://youtu.be/AbCdEf123_-", "https://youtu.be/AbCdEf123_-"],
      ["https://www.nicovideo.jp/watch/sm123", "https://nico.ms/sm123"],
      ["https://www.twitch.tv/videos/123", "https://www.twitch.tv/videos/123"],
    ]) {
      const { paste } = setup(
        os,
        async () =>
          new Response(
            '<meta property="og:title" content="架空の動画"><meta property="og:image" content="https://cdn.example.test/image.jpg?utm_source=share">',
          ),
      );
      assert.equal(await paste(url), `架空の動画\n${pasteUrl} https://cdn.example.test/image.jpg`);
    }
  });

  test(`${os}: TikTokの公式oEmbedを使用し、短い共有URLがあれば保持する`, async () => {
    const short = "https://vt.tiktok.com/Fixture/";
    const canonical = "https://www.tiktok.com/@fixture/video/123";
    const { paste, requests } = setup(os, async (url) => {
      if (url === short)
        return new Response(null, {
          status: 302,
          headers: { [os === "web" ? "x-ore-location" : "location"]: canonical },
        });
      if (url === canonical) return new Response("public video page");
      assert.equal(new URL(url).pathname, "/oembed");
      assert.equal(new URL(url).searchParams.get("url"), canonical);
      return Response.json({
        title: "架空の縦動画",
        thumbnail_url: "https://cdn.example.test/cover.jpg?utm_source=share&signature=keep",
        html: "<script>doNotRun()</script>",
      });
    });
    assert.equal(await paste(short), `架空の縦動画\n${short} https://cdn.example.test/cover.jpg?signature=keep`);
    assert.equal(requests.length, 3);
  });

  test(`${os}: Instagramの公開キャプションをSNS形式で貼り付ける`, async () => {
    const image = "https://scontent-nrt1-1.cdninstagram.com/v/t51.71878-15/photo.jpg";
    const { paste } = setup(
      os,
      async () =>
        new Response(
          `<meta property="og:title" content="架空の投稿者 (@fixture) • Instagram"><meta property="og:description" content='12 likes, 3 comments - fixture on October 15, 2026: "架空のキャプション https://example.test/?id=1&amp;utm_source=ig"'><meta property="og:image" content="${image}?_nc_cat=108&amp;ccb=7-5&amp;_nc_sid=share&amp;efg=extra&amp;_nc_zt=23&amp;oh=a%2Fb%3D&amp;oe=123&amp;utm_source=ig">`,
        ),
    );
    assert.equal(
      await paste("https://www.instagram.com/p/Fixture/"),
      `架空の投稿者 @fixture\n架空のキャプション https://example.test/?id=1\n${image}?oh=a%2Fb%3D&oe=123\nhttps://www.instagram.com/p/Fixture/`,
    );
  });

  test(`${os}: ログインや外部ホストへのリダイレクト先を取得しない`, async () => {
    for (const destination of [
      "https://www.instagram.com/accounts/login/",
      "https://127.0.0.1/",
      "https://evil.test/",
      "https://www.youtube.com/watch?v=AbCdEf123_-",
    ]) {
      const { paste, requests } = setup(
        os,
        async () =>
          new Response(null, { status: 302, headers: { [os === "web" ? "x-ore-location" : "location"]: destination } }),
      );
      await assert.rejects(paste("https://vt.tiktok.com/Fixture/"), /取得/);
      assert.equal(requests.length, 1);
    }
  });
}

test("TikTokの転送先に共有用クエリがあっても、正規URLで公式oEmbedを取得する", async () => {
  const { paste } = setup("web", async (url) => {
    if (url === "https://vt.tiktok.com/Fixture/")
      return new Response(null, {
        status: 302,
        headers: { "x-ore-location": "https://www.tiktok.com/@fixture/video/123?_r=1&_t=share" },
      });
    if (url === "https://www.tiktok.com/@fixture/video/123") return new Response("video page");
    assert.equal(new URL(url).searchParams.get("url"), "https://www.tiktok.com/@fixture/video/123");
    return Response.json({ title: "縦動画" });
  });
  assert.equal(await paste("https://vt.tiktok.com/Fixture/"), "縦動画\nhttps://vt.tiktok.com/Fixture/");
});

test("ネイティブが自動転送した場合も最終URLを確認し、ログイン画面を使わない", async () => {
  for (const finalUrl of ["https://www.tiktok.com/@fixture/video/123?_r=1", "https://www.tiktok.com/login"]) {
    const { paste } = setup("android", async (url) => {
      if (url.includes("/oembed?")) return Response.json({ title: "縦動画" });
      const response = new Response("video page");
      Object.defineProperty(response, "url", { value: finalUrl });
      return response;
    });
    if (finalUrl.includes("/login")) await assert.rejects(paste("https://vt.tiktok.com/Fixture/"), /取得/);
    else assert.equal(await paste("https://vt.tiktok.com/Fixture/"), "縦動画\nhttps://vt.tiktok.com/Fixture/");
  }
});

test("Xの既存処理をそのまま呼び、他SNSのネットワーク処理を通さない", async () => {
  const { paste, requests } = setup("android", async () => assert.fail("unexpected fetch"));
  assert.equal(
    await paste("https://x.com/fixture/status/123"),
    "既存のX形式 https://x.com/fixture/status/123\nhttps://example.test/article?id=1",
  );
  assert.deepEqual(requests, []);
});

test("未対応URL・HTTP失敗・ログイン画面・壊れたoEmbedは貼り付け結果を返さない", async () => {
  for (const [url, response] of [
    ["https://evil.test/", new Response("unused")],
    ["https://youtu.be/AbCdEf123_-", new Response("error", { status: 503 })],
    ["https://www.instagram.com/p/Fixture/", new Response("<title>Login • Instagram</title>")],
    ["https://www.tiktok.com/@fixture/video/123", new Response("not json")],
  ]) {
    const { paste } = setup("android", async () => response);
    await assert.rejects(paste(url));
  }
});

test("タイムアウト時は取得を中止し、タイマーを必ず解除する", async () => {
  let expire;
  let cleared = false;
  const { paste } = setup(
    "android",
    async (_url, { signal }) => {
      expire();
      signal.throwIfAborted();
    },
    {
      setTimeout: (callback) => {
        expire = callback;
        return 1;
      },
      clearTimeout: () => {
        cleared = true;
      },
    },
  );
  await assert.rejects(paste("https://youtu.be/AbCdEf123_-"), /タイムアウト/);
  assert.equal(cleared, true);
});
