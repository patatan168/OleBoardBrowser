/** 自作の架空投稿で、本文・添付媒体の抽出と貼り付け形式を検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  extractXPostPageMetadata,
  extractXPostText,
  formatXPostForPaste,
  formatXStatusDate,
  getXPostShortUrls,
  hasXPostMediaLink,
  isXPostMediaStatusUrl,
  parseXStatusUrl,
} from "./xPostPaste.ts";

// 投稿IDは2026年1月の架空の日時と固定連番から組み立てた値。実投稿の本文・媒体は使わない。
const statusUrl = "https://x.com/fixture_user/status/2006561011921846289";
const status = parseXStatusUrl(statusUrl);

test("Xと旧Twitterの共有URLから投稿URLを正規化する", () => {
  assert.deepEqual(status, {
    canonicalUrl: statusUrl,
    handle: "fixture_user",
    statusId: "2006561011921846289",
  });
  assert.equal(
    parseXStatusUrl(`投稿はこちら https://twitter.com/fixture_user/status/2006561011921846289?s=20`)?.canonicalUrl,
    statusUrl,
  );
  assert.equal(
    parseXStatusUrl("https://mobile.twitter.com/fixture_user/status/2006561011921846289/video/1")?.canonicalUrl,
    statusUrl,
  );
  assert.deepEqual(parseXStatusUrl("https://twitter.com/i/web/status/2006561011921846289"), {
    canonicalUrl: "https://x.com/i/status/2006561011921846289",
    handle: null,
    statusId: "2006561011921846289",
  });
  assert.equal(parseXStatusUrl("https://x.com/fixture_user"), null);
});

test("X投稿ページから本文と元のpbs.twimg.com画像URLを取り出す", () => {
  const metadata = extractXPostPageMetadata(`<html><head>
    <link imageSrcSet="https://pbs.twimg.com/media/FixtureImage001?format=webp&amp;name=small 680w">
    <meta property="og:description" content="本文1行目 &quot;引用&quot;
本文2行目 https://t.co/Video123

#タグ">
    <meta property="og:image" content="https://pbs.twimg.com/media/FixtureImage001.jpg:large">
    <meta content="https://pbs.twimg.com/media/SecondImage.png" itemProp="contentUrl">
  </head></html>`);
  assert.deepEqual(metadata, {
    description: '本文1行目 "引用"\n本文2行目 https://t.co/Video123\n\n#タグ',
    mediaUrls: ["https://pbs.twimg.com/media/FixtureImage001.jpg", "https://pbs.twimg.com/media/SecondImage.png"],
  });
});

test("対象articleがない旧Xページでも、そのページ固有のOG静止画だけを取り出す", () => {
  assert.deepEqual(
    extractXPostPageMetadata(
      `<head>
        <meta property="og:url" content="https://x.com/user/status/123">
        <meta property="og:image" content="https://pbs.twimg.com/media/TargetPhoto.jpg:large">
      </head>
      <article data-tweet-id="999"><meta content="https://pbs.twimg.com/media/Unrelated.jpg" itemProp="contentUrl"></article>`,
      "123",
    ),
    { description: null, mediaUrls: ["https://pbs.twimg.com/media/TargetPhoto.jpg"] },
  );
});

test("pic.twitter.comの表示文字から画像付き投稿を判定する", () => {
  assert.equal(hasXPostMediaLink('<a href="https://t.co/Photo123">pic.twitter.com/Photo123</a>'), true);
  assert.equal(hasXPostMediaLink('<a href="http://t.co/Video123">pic.x.com/Video123</a>'), true);
  assert.equal(hasXPostMediaLink('<a href="https://t.co/Article123">example.com/article</a>'), false);
});

test("Xの写真・動画個別URLだけを添付メディア展開先として判定する", () => {
  assert.equal(isXPostMediaStatusUrl("https://twitter.com/user/status/123/video/1"), true);
  assert.equal(isXPostMediaStatusUrl("https://mobile.x.com/user/status/123/photo/2"), true);
  assert.equal(isXPostMediaStatusUrl("https://x.com/user/status/123"), false);
  assert.equal(isXPostMediaStatusUrl("https://x.com.evil.example/user/status/123/video/1"), false);
});

test("oEmbed本文の改行、リンク文字、文字参照をプレーンテキストへ変換する", () => {
  assert.equal(
    extractXPostText('<p lang="ja">1行目<br>2行目 &amp; <a href="https://x.com/hashtag/test">#test</a></p>'),
    "1行目\n2行目 & #test",
  );
});

test("pic.twitter.comなどの短縮表示をt.coの展開先URLへ戻す", () => {
  const html =
    '<p>画像 <a href="http://t.co/Photo123">pic.x.com/Photo…</a><br>記事 <a href="https://t.co/Article456">example.com/article…</a><br><a href="https://x.com/hashtag/test">#test</a></p>';
  assert.deepEqual(getXPostShortUrls(html), ["https://t.co/Photo123", "https://t.co/Article456"]);
  assert.equal(
    extractXPostText(
      html,
      new Map([
        ["https://t.co/Photo123", "https://x.com/user/status/123/photo/1"],
        ["https://t.co/Article456", "https://example.com/article/full"],
      ]),
    ),
    "画像 https://x.com/user/status/123/photo/1\n記事 https://example.com/article/full\n#test",
  );
});

test("対象X投稿からMP4と動画サムネイルを取り出し、返信と引用の媒体を除外する", () => {
  const videoStatusId = "2007285787653046295";
  const metadata = extractXPostPageMetadata(
    `<html><head><meta property="og:description" content="動画本文 https://t.co/Video123"></head><body>
      <article data-tweet-id="${videoStatusId}">
        <meta content="https://video.twimg.com/ext_tw_video/2007285535994806301/pu/pl/master.m3u8" itemProp="contentUrl">
        <meta content="https://video.twimg.com/ext_tw_video/2007285535994806301/pu/vid/avc1/1280x720/FixtureVideo001.mp4?tag=12" itemProp="contentUrl">
        <meta content="https://pbs.twimg.com/ext_tw_video_thumb/2007285535994806301/pu/img/FixturePoster01.jpg?name=small" itemProp="thumbnailUrl">
        <meta content="https://video.twimg.com.evil.example/ext_tw_video/2007285535994806301/pu/vid/evil.mp4" itemProp="contentUrl">
        <meta content="http://video.twimg.com/ext_tw_video/2007285535994806301/pu/vid/insecure.mp4" itemProp="contentUrl">
        <meta content="https://pbs.twimg.com/profile_images/123/avatar.jpg" itemProp="thumbnailUrl">
        <article data-tweet-id="999"><meta content="https://pbs.twimg.com/media/QuotedImage.jpg" itemProp="contentUrl"></article>
      </article>
      <article data-tweet-id="998"><meta content="https://pbs.twimg.com/media/ReplyImage.jpg" itemProp="contentUrl"></article>
    </body></html>`,
    videoStatusId,
  );
  assert.deepEqual(metadata, {
    description: "動画本文 https://t.co/Video123",
    mediaUrls: [
      "https://video.twimg.com/ext_tw_video/2007285535994806301/pu/vid/avc1/1280x720/FixtureVideo001.mp4",
      "https://pbs.twimg.com/ext_tw_video_thumb/2007285535994806301/pu/img/FixturePoster01.jpg",
    ],
  });
});

test("対象articleがないページでは返信や推薦の媒体を対象投稿へ混入しない", () => {
  assert.deepEqual(
    extractXPostPageMetadata(
      '<article data-tweet-id="999"><meta content="https://pbs.twimg.com/media/Unrelated.jpg" itemProp="contentUrl"></article>',
      "123",
    ),
    { description: null, mediaUrls: [] },
  );
});

test("animated GIF、Amplify動画、静止画を添付順で抽出し、動画は最大画質を選ぶ", () => {
  const metadata = extractXPostPageMetadata(
    `<article data-tweet-id="123">
      <meta content="https://video.twimg.com/tweet_video/AnimatedGif.mp4?tag=5" itemProp="contentUrl">
      <meta content="https://pbs.twimg.com/tweet_video_thumb/AnimatedGif.jpg" itemProp="thumbnailUrl">
      <meta content="https://video.twimg.com/amplify_video/456/vid/avc1/640x360/low.mp4" itemProp="contentUrl">
      <meta content="https://video.twimg.com/amplify_video/456/vid/avc1/1280x720/high.mp4?tag=14" itemProp="contentUrl">
      <meta content="https://pbs.twimg.com/amplify_video_thumb/456/img/Poster?format=webp&amp;name=small" itemProp="thumbnailUrl">
      <meta content="https://pbs.twimg.com/media/PhotoId?format=webp&amp;name=orig" itemProp="contentUrl">
      <meta content="https://pbs.twimg.com/media/PhotoId.jpg?name=thumb" itemProp="thumbnailUrl">
    </article>`,
    "123",
  );
  assert.deepEqual(metadata, {
    description: null,
    mediaUrls: [
      "https://video.twimg.com/tweet_video/AnimatedGif.mp4",
      "https://pbs.twimg.com/tweet_video_thumb/AnimatedGif.jpg",
      "https://video.twimg.com/amplify_video/456/vid/avc1/1280x720/high.mp4",
      "https://pbs.twimg.com/amplify_video_thumb/456/img/Poster.webp",
      "https://pbs.twimg.com/media/PhotoId.webp",
    ],
  });
});

test("Snowflake投稿IDを日本時間の秒単位表記へ変換する", () => {
  assert.equal(formatXStatusDate("2006561011921846289"), "2026/01/01 12:00:00");
  assert.equal(formatXStatusDate("2007285787653046295"), "2026/01/03 12:00:00");
});

test("X投稿を名前、ID、日時、本文、URLの順で貼り付け形式へ整形する", () => {
  assert.ok(status);
  assert.equal(
    formatXPostForPaste(
      {
        author_name: "架空の検証者🧪📐",
        author_url: "https://x.com/fixture_user",
        html: '<blockquote><p lang="ja">表示確認😀😀😀<br>検証用に組み立てた本文の二行目です。😀😀😀<br>改行と絵文字をこの行でも確認します❕🤍<br><a href="https://x.com/hashtag/test">#表示検証_三行</a></p></blockquote>',
        url: statusUrl,
      },
      status,
    ),
    `架空の検証者🧪📐 @fixture_user (2026/01/01 12:00:00)
表示確認😀😀😀
検証用に組み立てた本文の二行目です。😀😀😀
改行と絵文字をこの行でも確認します❕🤍
#表示検証_三行
${statusUrl}`,
  );
});

test("引用リポスト末尾の引用先URLを省き、本文と貼り付け元URLを残す", () => {
  const quotedUrl = "https://twitter.com/quoted_user/status/2006923399787446291?s=20";
  const shortUrl = "https://t.co/QuotedPost";
  const expected = `投稿者 @fixture_user (2026/01/01 12:00:00)\n引用へのコメント\n${statusUrl}`;
  for (const [html, expandedUrls, metadata] of [
    [`<p>引用へのコメント <a href="${shortUrl}">twitter.com/quoted_user/…</a></p>`, new Map([[shortUrl, quotedUrl]])],
    [`<p>引用へのコメント<br><a href="${quotedUrl}">${quotedUrl}</a></p>`, new Map()],
    [`<p>引用へのコメント <a href="${quotedUrl}">twitter.com/quoted_user/…</a></p>`, new Map()],
    [
      "<p>fallback</p>",
      new Map([[shortUrl, quotedUrl]]),
      { description: `引用へのコメント\n${shortUrl}`, mediaUrls: [] },
    ],
  ]) {
    assert.equal(
      formatXPostForPaste(
        { author_name: "投稿者", author_url: "https://x.com/fixture_user", html, url: statusUrl },
        status,
        expandedUrls,
        metadata,
      ),
      expected,
    );
  }
});

test("文中の投稿リンク・外部URL・未展開短縮URLは引用先として省略しない", () => {
  for (const text of [
    "参照 https://x.com/quoted_user/status/123 を確認",
    "外部記事 https://example.com/article",
    "別ホスト https://x.com.evil.example/quoted_user/status/123",
    "未展開 https://t.co/UnknownQuote",
  ]) {
    const pasted = formatXPostForPaste(
      { author_name: "投稿者", author_url: "https://x.com/fixture_user", html: `<p>${text}</p>`, url: statusUrl },
      status,
    );
    assert.ok(pasted.includes(`\n${text}\n`));
    assert.ok(pasted.endsWith(statusUrl));
  }
});

test("pic.twitter.comを直接画像URLへ変え、展開済み外部URLとともに整形する", () => {
  const mediaStatusUrl = "https://x.com/fixture_team/status/2006923399787446291";
  const mediaStatus = parseXStatusUrl(mediaStatusUrl);
  assert.ok(mediaStatus);
  assert.equal(
    formatXPostForPaste(
      {
        author_name: "架空の検証チーム🔷🔶",
        author_url: "https://x.com/fixture_team",
        html: '<p>fallback <a href="https://t.co/FixturePic">pic.twitter.com/FixturePic</a></p>',
        url: mediaStatusUrl,
      },
      mediaStatus,
      new Map([["https://t.co/FixtureLink", "https://youtu.be/DemoVideo01"]]),
      {
        description:
          "【🧪架空の表示テスト結果🧪】\n\nこの文章は検証用に作成した架空の案内です。\n\n確認用の外部リンクはこちら。\nhttps://t.co/FixtureLink\n\n#表示検証　#表示検証_三行",
        mediaUrls: ["https://pbs.twimg.com/media/FixtureImage001.jpg"],
      },
    ),
    `架空の検証チーム🔷🔶 @fixture_team (2026/01/02 12:00:00)
【🧪架空の表示テスト結果🧪】

この文章は検証用に作成した架空の案内です。

確認用の外部リンクはこちら。
https://youtu.be/DemoVideo01

#表示検証　#表示検証_三行
https://pbs.twimg.com/media/FixtureImage001.jpg
${mediaStatusUrl}`,
  );
});

test("動画付きX投稿をMP4、サムネイル、投稿URLの順で貼り付ける", () => {
  const videoStatusUrl = "https://x.com/fixture_team/status/2007285787653046295";
  const videoStatus = parseXStatusUrl(videoStatusUrl);
  assert.ok(videoStatus);
  assert.equal(
    formatXPostForPaste(
      {
        author_name: "架空の検証チーム🔷🔶",
        author_url: "https://x.com/fixture_team",
        html: '<p>fallback <a href="https://t.co/FixtureVideo">pic.twitter.com/FixtureVideo</a></p>',
        url: videoStatusUrl,
      },
      videoStatus,
      new Map([["https://t.co/FixtureVideo", "https://twitter.com/fixture_team/status/2007285787653046295/video/1"]]),
      {
        description:
          "【#表示検証 動画のお知らせ】\n\nこの投稿はテスト専用の文章です。\n長い行の折り返しを確認するために\n同じ段落へ複数の行を配置しています。\n\n#動画表示確認\n\n▼続きは関連情報へ▼ https://t.co/FixtureVideo",
        mediaUrls: [
          "https://video.twimg.com/ext_tw_video/2007285535994806301/pu/vid/avc1/1280x720/FixtureVideo001.mp4",
          "https://pbs.twimg.com/ext_tw_video_thumb/2007285535994806301/pu/img/FixturePoster01.jpg",
        ],
      },
    ),
    `架空の検証チーム🔷🔶 @fixture_team (2026/01/03 12:00:00)
【#表示検証 動画のお知らせ】

この投稿はテスト専用の文章です。
長い行の折り返しを確認するために
同じ段落へ複数の行を配置しています。

#動画表示確認

▼続きは関連情報へ▼
https://video.twimg.com/ext_tw_video/2007285535994806301/pu/vid/avc1/1280x720/FixtureVideo001.mp4
https://pbs.twimg.com/ext_tw_video_thumb/2007285535994806301/pu/img/FixturePoster01.jpg
${videoStatusUrl}`,
  );
});

test("articleのない新形式ページから対象投稿の4枚を重複なく貼り付ける", () => {
  const url = "https://x.com/fixture_gallery/status/2007648175518646303";
  const reference = parseXStatusUrl(url);
  const ids = ["FixtureImage101", "FixtureImage102", "FixtureImage103", "FixtureImage104"];
  const photos = ids
    .map(
      (id, index) => `<a href="/fixture_gallery/status/${reference.statusId}/photo/${index + 1}">
    <img src="https://pbs.twimg.com/media/${id}?format=webp&amp;name=large"
      srcSet="https://pbs.twimg.com/media/${id}?format=webp&amp;name=small 680w"/>
    </a><a href="/fixture_gallery/status/${reference.statusId}/photo/${index + 1}"></a>`,
    )
    .join("");
  const html = `<meta property="og:url" content="${url}">
    <meta property="og:image" content="https://pbs.twimg.com/media/${ids[0]}?format=webp&amp;name=large">
    <a href="/other/status/999/photo/1"><img src="https://pbs.twimg.com/media/Reply.jpg"></a>
    ${photos}${photos}
    <a href="https://x.com.evil.example/fixture_gallery/status/${reference.statusId}/photo/5"><img src="https://pbs.twimg.com/media/Foreign.jpg"></a>
    <a href="/fixture_gallery/status/${reference.statusId}/photo/5"><img src="https://pbs.twimg.com.evil.example/media/Fake.jpg"></a>`;
  const expected = ids.map((id) => `https://pbs.twimg.com/media/${id}.webp`);
  for (const statusId of [reference.statusId, undefined]) {
    const metadata = extractXPostPageMetadata(html, statusId);
    assert.deepEqual(metadata.mediaUrls, expected);
    const pasted = formatXPostForPaste(
      {
        author_name: "投稿者",
        author_url: "https://x.com/fixture_gallery",
        url,
        html: '<p>本文 <a href="https://t.co/Photos">pic.x.com/Photos</a></p>',
      },
      reference,
      new Map(),
      metadata,
    );
    assert.deepEqual(pasted.split("\n").slice(2, -1), expected);
    assert.ok(!pasted.includes("pic.x.com"));
  }
});
