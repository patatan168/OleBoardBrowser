/** SNS・動画・配信の公開メタデータを、本文や配信状態を混同せず整形することを検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { extractSnsPasteMetadata, formatSnsPaste } from "./snsPasteMetadata.ts";
import { parseSnsPasteUrl } from "./snsPasteUrl.ts";

const target = parseSnsPasteUrl("https://youtu.be/AbCdEf123_-");
const now = Date.parse("2026-10-15T00:00:00Z");
const thumbnail = "https://i.ytimg.com/vi/AbCdEf123_-/hqdefault.jpg";
const head = `<meta property="og:title" content="架空の動画 &amp; 検証"><meta property="og:image" content="${thumbnail}">`;

test("通常動画はタイトル、短いURLとサムネイルの2行で貼り付ける", () => {
  assert.equal(
    formatSnsPaste(target, extractSnsPasteMetadata(head, target), now),
    `架空の動画 & 検証\n${target.pasteUrl} ${thumbnail}`,
  );
});

test("配信前だけ日本時間の開始日時を付け、配信中と終了後には付けない", () => {
  for (const [details, prefix] of [
    [{ isLiveNow: false, startTimestamp: "2026-10-15T12:30:00Z" }, "[2026/10/15  21:30開始]"],
    [{ isLiveNow: true, startTimestamp: "2026-10-15T12:30:00Z" }, ""],
    [{ isLiveNow: false, startTimestamp: "2026-10-14T12:30:00Z", endTimestamp: "2026-10-14T13:30:00Z" }, ""],
    [{ isLiveNow: false, startTimestamp: "invalid" }, ""],
  ]) {
    const html = `${head}<script>var ytInitialPlayerResponse = ${JSON.stringify({ microformat: { playerMicroformatRenderer: { liveBroadcastDetails: details } } })};</script>`;
    assert.equal(
      formatSnsPaste(target, extractSnsPasteMetadata(html, target), now),
      `${prefix}架空の動画 & 検証\n${target.pasteUrl} ${thumbnail}`,
    );
  }
});

test("通常の公開日を配信予定にせず、VideoObject内のBroadcastEventだけを予定として使う", () => {
  const video = {
    "@type": "VideoObject",
    name: "架空の配信",
    thumbnailUrl: thumbnail,
    uploadDate: "2026-10-16T00:00:00Z",
  };
  const html = (value) => `<script type="application/ld+json">${JSON.stringify(value)}</script>`;
  assert.ok(formatSnsPaste(target, extractSnsPasteMetadata(html(video), target), now).startsWith("架空の配信\n"));
  video.publication = { "@type": "BroadcastEvent", isLiveBroadcast: true, startDate: "2026-10-16T00:00:00Z" };
  assert.ok(
    formatSnsPaste(target, extractSnsPasteMetadata(html(video), target), now).startsWith(
      "[2026/10/16  09:00開始]架空の配信\n",
    ),
  );
});

test("ニコニコの開始待ちが予定時刻を過ぎても開始予定を残し、開場時刻は使わない", () => {
  const nico = parseSnsPasteUrl("https://nico.ms/lv123");
  const data = JSON.stringify({
    program: {
      title: "架空の生放送",
      status: "RESERVED",
      openTime: Date.parse("2026-10-14T22:30:00Z") / 1000,
      beginTime: Date.parse("2026-10-14T23:00:00Z") / 1000,
    },
  }).replaceAll('"', "&quot;");
  const html = `<meta property="og:title" content="架空の生放送"><script id="embedded-data" data-props="${data}"></script>`;
  assert.equal(
    formatSnsPaste(nico, extractSnsPasteMetadata(html, nico), now),
    "[2026/10/15  08:00開始]架空の生放送\nhttps://nico.ms/lv123",
  );
});

test("別動画IDの構造化データを本編に使わず、対象ページのOG情報を使う", () => {
  const html = `${head}<script type="application/ld+json">${JSON.stringify({ "@type": "VideoObject", url: "https://www.youtube.com/watch?v=OtherVid123", name: "別動画", thumbnailUrl: "https://cdn.example.test/other.jpg" })}</script>`;
  assert.equal(
    formatSnsPaste(target, extractSnsPasteMetadata(html, target), now),
    `架空の動画 & 検証\n${target.pasteUrl} ${thumbnail}`,
  );
});

test("Twitchの推薦クリップやプロフィールを対象配信のタイトル・サムネイルに使わない", () => {
  const twitch = parseSnsPasteUrl("https://www.twitch.tv/fixture");
  const html = `<meta property="og:title" content="fixture - Twitch"><meta property="og:image" content="https://static-cdn.jtvnw.net/avatar.jpg"><script type="application/ld+json">${JSON.stringify(
    {
      "@graph": [
        { "@type": "ProfilePage", mainEntity: { "@type": "Person", name: "投稿者" } },
        {
          "@type": "ItemList",
          itemListElement: [
            { "@type": "VideoObject", name: "別のクリップ", thumbnailUrl: "https://static-cdn.jtvnw.net/other.jpg" },
          ],
        },
      ],
    },
  )}</script>`;
  assert.throws(() => formatSnsPaste(twitch, extractSnsPasteMetadata(html, twitch), now), /配信.*取得/);
});

test("Instagramは投稿者・日時・本文・画像・元投稿URLの順にする", () => {
  const instagram = parseSnsPasteUrl("https://www.instagram.com/p/FixturePost/");
  const html = `<script type="application/ld+json">${JSON.stringify({
    "@type": "SocialMediaPosting",
    articleBody: "架空の本文\n2行目🧪",
    datePublished: "2026-10-14T15:00:00Z",
    author: { "@type": "Person", name: "架空の投稿者", alternateName: "fixture" },
    image: ["https://cdn.example.test/photo1.jpg", "https://cdn.example.test/photo2.jpg"],
  })}</script>`;
  assert.equal(
    formatSnsPaste(instagram, extractSnsPasteMetadata(html, instagram), now),
    `架空の投稿者 @fixture (2026/10/15 00:00:00)\n架空の本文\n2行目🧪\nhttps://cdn.example.test/photo1.jpg\nhttps://cdn.example.test/photo2.jpg\n${instagram.pasteUrl}`,
  );
});

test("サムネイルがなければURLだけにし、不正URLやページHTMLを貼り付けない", () => {
  for (const image of ["javascript:alert(1)", "data:image/png;base64,xxx", "https://u:p@cdn.example.test/image.jpg"]) {
    const metadata = extractSnsPasteMetadata(
      `<meta property="og:title" content="動画"><meta property="og:image" content="${image}">`,
      target,
    );
    assert.equal(formatSnsPaste(target, metadata, now), `動画\n${target.pasteUrl}`);
  }
  assert.throws(() => formatSnsPaste(target, extractSnsPasteMetadata("<h1>ログイン</h1>", target), now), /取得/);
});

test("Instagramのログイン案内は本文にせず、投稿本文の文字参照は二重に復号しない", () => {
  const instagram = parseSnsPasteUrl("https://www.instagram.com/p/FixturePost/");
  const login =
    '<meta property="og:title" content="Login • Instagram"><meta property="og:description" content="Log in to view this post">';
  assert.throws(() => formatSnsPaste(instagram, extractSnsPasteMetadata(login, instagram), now), /公開投稿本文/);
  const post = `<script type="application/ld+json">${JSON.stringify({ "@type": "SocialMediaPosting", articleBody: "文字列 &amp; をそのまま表示", author: { name: "架空の投稿者" } })}</script>`;
  assert.ok(
    formatSnsPaste(instagram, extractSnsPasteMetadata(post, instagram), now).includes("文字列 &amp; をそのまま表示"),
  );
});

test("TikTokの別動画・非公開・取得失敗・壊れた投稿データを貼り付けない", () => {
  const target = parseSnsPasteUrl("https://www.tiktok.com/@fixture/video/123");
  for (const detail of [
    { statusCode: 0, itemInfo: { itemStruct: { id: "456", desc: "別動画" } } },
    { statusCode: 0, itemInfo: { itemStruct: { id: "123", desc: "非公開", privateItem: true } } },
    { statusCode: 0, itemInfo: { itemStruct: { id: "123", desc: "非公開", secret: true } } },
    { statusCode: 1, itemInfo: { itemStruct: { id: "123", desc: "取得失敗" } } },
    null,
  ]) {
    const body = detail ? JSON.stringify({ __DEFAULT_SCOPE__: { "webapp.video-detail": detail } }) : "broken";
    const html = `<meta property="og:title" content="採用しないタイトル"><script id="__UNIVERSAL_DATA_FOR_REHYDRATION__">${body}</script>`;
    assert.throws(() => formatSnsPaste(target, extractSnsPasteMetadata(html, target), now), /タイトル.*取得/);
  }
});
