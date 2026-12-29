/** X貼付の取得から整形まで、有効な画像形式の選択と失敗時の扱いを検証する。 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as reader from "../common/readResponseBytes.ts";
import * as parser from "./xPostPaste.ts";

const code = ts.transpileModule(readFileSync(new URL("./fetchXPostPaste.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const statusUrl = "https://x.com/user/status/2007648175518646303";

/** 公式応答と画像のHTTP応答を差し替え、実際の貼付入口を呼ぶ。 */
function setup({ os = "android", images = ["First.webp"], pageHtml, pageStatus = 200, probe, timers = {} }) {
  const requests = [];
  const exports = {};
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
      assert.equal(name, "@/functions/post/xPostPaste");
      return parser;
    },
    fetch: async (request, options) => {
      const url = request.startsWith("/proxy?") ? new URL(request, "https://local").searchParams.get("url") : request;
      if (url.startsWith("https://publish.x.com/")) {
        return Response.json({
          author_name: "投稿者",
          author_url: "https://x.com/user",
          html: '<p>本文 <a href="https://t.co/Photos">pic.x.com/Photos</a></p>',
          url: statusUrl,
        });
      }
      if (url === "https://t.co/Photos") return new Response(null, { status: 302 });
      if (url === statusUrl) {
        return new Response(
          pageHtml ??
            `<article data-tweet-id="2007648175518646303">${images
              .map((path) => `<meta itemprop="contentUrl" content="https://pbs.twimg.com/media/${path}">`)
              .join("")}</article>`,
          { status: pageStatus },
        );
      }
      requests.push(url);
      assert.equal(request, url, "CORS対応の画像CDNにはWebからも直接問い合わせる");
      assert.equal(options.method, "HEAD");
      assert.ok(options.signal);
      return probe(url, options);
    },
  });
  return { paste: () => exports.fetchXPostForPaste(statusUrl), requests };
}

const imageResponse = (type) => new Response(null, { headers: { "Content-Type": type } });
const missing = () => new Response(null, { status: 404 });

for (const os of ["android", "web"]) {
  test(`${os}: webpが404なら確認済みのjpgで貼り付ける`, async () => {
    const { paste, requests } = setup({
      os,
      probe: async (url) => (url.endsWith(".jpg") ? imageResponse("image/jpeg") : missing()),
    });
    const result = await paste();
    assert.ok(result.includes("\nhttps://pbs.twimg.com/media/First.jpg\n"));
    assert.ok(!result.includes(".webp"));
    assert.deepEqual(requests, ["https://pbs.twimg.com/media/First.webp", "https://pbs.twimg.com/media/First.jpg"]);
  });
}

test("有効なwebpは維持し、jpgも無効な画像はpngを選び、添付順を維持する", async () => {
  const { paste } = setup({
    images: ["First.webp", "Second.webp", "Third.png", "Fourth.gif"],
    probe: async (url) => {
      if (url.endsWith("First.webp")) return imageResponse("image/webp");
      if (url.endsWith(".png")) return imageResponse("image/png; charset=binary");
      if (url.endsWith("Fourth.gif")) return imageResponse("image/gif");
      return missing();
    },
  });
  assert.deepEqual((await paste()).split("\n").slice(2, -1), [
    "https://pbs.twimg.com/media/First.webp",
    "https://pbs.twimg.com/media/Second.png",
    "https://pbs.twimg.com/media/Third.png",
    "https://pbs.twimg.com/media/Fourth.gif",
  ]);
});

test("200でもHTMLや拡張子と異なる画像形式なら採用しない", async () => {
  const { paste } = setup({
    probe: async (url) => imageResponse(url.endsWith(".webp") ? "text/html" : "image/png"),
  });
  assert.ok((await paste()).includes("https://pbs.twimg.com/media/First.png"));
});

/** 画像を取得できなくても本文と元投稿へのリンクが残ることを確認する。 */
function assertTextWithoutImages(result) {
  assert.ok(result.includes("\n本文 "));
  assert.ok(result.endsWith(`\n${statusUrl}`));
  assert.ok(!result.includes("pbs.twimg.com"));
}

test("全形式が無効でも本文と元投稿URLを貼り付ける", async () => {
  const { paste } = setup({ probe: async () => missing() });
  assertTextWithoutImages(await paste());
});

test("通信例外でも未確認の拡張子へ置換しない", async () => {
  const { paste } = setup({
    probe: async () => {
      throw new TypeError("offline");
    },
  });
  assertTextWithoutImages(await paste());
});

test("画像確認のタイムアウトで通信を中止してタイマーを解除する", async () => {
  let expire;
  let cleared = false;
  const { paste } = setup({
    timers: {
      setTimeout: (callback) => {
        expire = callback;
        return 1;
      },
      clearTimeout: () => {
        cleared = true;
      },
    },
    probe: async (_url, { signal }) => {
      expire();
      signal.throwIfAborted();
    },
  });
  assertTextWithoutImages(await paste());
  assert.equal(cleared, true);
});

test("一部の画像だけ失敗した場合も本文と取得できた画像を残す", async () => {
  const { paste } = setup({
    images: ["First.webp", "Second.webp"],
    probe: async (url) => (url.endsWith("Second.png") ? imageResponse("image/png") : missing()),
  });
  const result = await paste();
  assert.ok(result.includes("\n本文\n"));
  assert.ok(result.includes("https://pbs.twimg.com/media/Second.png"));
  assert.ok(!result.includes("First."));
  assert.ok(result.endsWith(statusUrl));
});

test("投稿ページ取得に失敗してもoEmbedの本文を残す", async () => {
  const { paste, requests } = setup({ pageStatus: 503 });
  assertTextWithoutImages(await paste());
  assert.deepEqual(requests, []);
});

test("架空の投稿のphotoリンク形式でwebpクエリを有効な直接URLへ変換する", async () => {
  const { paste } = setup({
    pageHtml:
      '<a href="/user/status/2007648175518646303/photo/1"><img src="https://pbs.twimg.com/media/FixtureImage002?format=webp&amp;name=large"></a>',
    probe: async (url) => (url.endsWith(".jpg") ? imageResponse("image/jpeg") : missing()),
  });
  assert.ok((await paste()).includes("https://pbs.twimg.com/media/FixtureImage002.jpg"));
});

test("動画URLは維持し、動画サムネイルにも有効な拡張子を選ぶ", async () => {
  const video = "https://video.twimg.com/tweet_video/Video.mp4";
  const { paste } = setup({
    pageHtml: `<article data-tweet-id="2007648175518646303">
      <meta itemprop="contentUrl" content="${video}">
      <meta itemprop="thumbnailUrl" content="https://pbs.twimg.com/tweet_video_thumb/Video.webp">
      </article>`,
    probe: async (url) => (url.endsWith(".jpg") ? imageResponse("image/jpeg") : missing()),
  });
  assert.ok((await paste()).includes(`${video}\nhttps://pbs.twimg.com/tweet_video_thumb/Video.jpg`));
});
