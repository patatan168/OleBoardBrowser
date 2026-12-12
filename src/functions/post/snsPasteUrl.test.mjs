/** SNS貼付の対象URLと公式短縮URLを、架空のIDだけで検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { cleanSnsPasteText, isAllowedSnsPasteFetchUrl, parseSnsPasteUrl } from "./snsPasteUrl.ts";

test("共有文から対象URLを取り出し、追跡用クエリを除いて公式の短い形式へ揃える", () => {
  for (const [input, service, canonical, pasted] of [
    [
      "動画 https://youtu.be/AbCdEf123_-?si=tracking",
      "youtube",
      "https://www.youtube.com/watch?v=AbCdEf123_-",
      "https://youtu.be/AbCdEf123_-",
    ],
    [
      "https://m.youtube.com/live/AbCdEf123_-?feature=share",
      "youtube",
      "https://www.youtube.com/watch?v=AbCdEf123_-",
      "https://youtu.be/AbCdEf123_-",
    ],
    [
      "https://www.nicovideo.jp/watch/sm123?from=share",
      "niconico",
      "https://www.nicovideo.jp/watch/sm123",
      "https://nico.ms/sm123",
    ],
    ["https://nico.ms/lv123", "niconico", "https://live.nicovideo.jp/watch/lv123", "https://nico.ms/lv123"],
    [
      "https://www.twitch.tv/fixture/clip/FixtureClip",
      "twitch",
      "https://www.twitch.tv/fixture/clip/FixtureClip",
      "https://clips.twitch.tv/FixtureClip",
    ],
    [
      "https://www.twitch.tv/videos/123?filter=all",
      "twitch",
      "https://www.twitch.tv/videos/123",
      "https://www.twitch.tv/videos/123",
    ],
    [
      "https://www.instagram.com/p/FixturePost/?igsh=tracking",
      "instagram",
      "https://www.instagram.com/p/FixturePost/",
      "https://www.instagram.com/p/FixturePost/",
    ],
    [
      "https://www.tiktok.com/@fixture/video/123?is_from_webapp=1",
      "tiktok",
      "https://www.tiktok.com/@fixture/video/123",
      "https://www.tiktok.com/@fixture/video/123",
    ],
    [
      "https://twitter.com/fixture/status/123?s=20",
      "x",
      "https://x.com/fixture/status/123",
      "https://x.com/fixture/status/123",
    ],
  ]) {
    const target = parseSnsPasteUrl(input);
    assert.equal(target?.service, service);
    assert.equal(target?.canonicalUrl, canonical);
    assert.equal(target?.pasteUrl, pasted);
  }
});

test("任意ホスト・プロフィール・ログインページ・URL偽装を取得対象にしない", () => {
  for (const input of [
    "https://www.youtube.com.evil.test/watch?v=AbCdEf123_-",
    "https://127.0.0.1/watch?v=AbCdEf123_-",
    "https://www.youtube.com:444/watch?v=AbCdEf123_-",
    "https://u:p@www.youtube.com/watch?v=AbCdEf123_-",
    "https://www.instagram.com/fixture/",
    "https://www.tiktok.com/@fixture",
    "https://www.twitch.tv/settings",
    "https://www.youtube.com/playlist?list=123",
    "https://www.youtube.com/watch?v=invalid",
  ])
    assert.equal(parseSnsPasteUrl(input), null, input);
});

test("取得先は投稿ページか固定の公式oEmbedだけを許可する", () => {
  assert.equal(isAllowedSnsPasteFetchUrl(new URL("https://www.youtube.com/watch?v=AbCdEf123_-")), true);
  assert.equal(
    isAllowedSnsPasteFetchUrl(
      new URL("https://www.tiktok.com/oembed?url=https%3A%2F%2Fwww.tiktok.com%2F%40fixture%2Fvideo%2F123"),
    ),
    true,
  );
  for (const target of [
    "https://www.tiktok.com/oembed?url=https://evil.test/",
    "https://www.youtube.com/oembed?url=https://127.0.0.1/",
    "https://www.youtube.com/redirect?q=https://evil.test",
    "https://www.instagram.com/accounts/login/",
    "https://www.twitch.tv/settings",
    "https://vm.tiktok.com/Fixture/?redirect=https://evil.test",
  ])
    assert.equal(isAllowedSnsPasteFetchUrl(new URL(target)), false, target);
});

test("本文と画像の追跡クエリを除き、動画ID・再生位置・署名の表記を保持する", () => {
  const source = [
    "本文（https://www.youtube.com/watch?v=AbCdEf123_-&si=share&utm_source=app&t=30）。",
    "https://cdn.example.test/image.jpg?format=webp&utm_medium=social&token=a%20b%2fc&expires=123&signature=abc%2Bdef#image",
    "https://www.instagram.com/p/Fixture/?igsh=share&img_index=2",
    "https://x.com/fixture/status/123?s=46&t=tracking",
    "https://example.test/search?q=test&s=keep&t=keep&fbclid=tracking&utm_source=a&utm_source=b",
  ].join("\n");
  assert.equal(
    cleanSnsPasteText(source),
    [
      "本文（https://www.youtube.com/watch?v=AbCdEf123_-&t=30）。",
      "https://cdn.example.test/image.jpg?format=webp&token=a%20b%2fc&expires=123&signature=abc%2Bdef#image",
      "https://www.instagram.com/p/Fixture/?img_index=2",
      "https://x.com/fixture/status/123",
      "https://example.test/search?q=test&s=keep&t=keep",
    ].join("\n"),
  );
});

test("不要クエリがなければ本文とURLの表記を変えず、不正なURLもそのまま残す", () => {
  const source = "表記 &amp; https://example.test:443/a?q=a%20b#part\nhttps://[invalid/?utm_source=test";
  assert.equal(cleanSnsPasteText(source), source);
});

test("YouTubeの静止サムネイルはv・sqp・rsなどのクエリを省き、動画IDと画像パスを保持する", () => {
  for (const url of [
    "https://i.ytimg.com/vi/AbCdEf123_-/maxresdefault.jpg?v=6911ace0",
    "https://i1.ytimg.com/vi/AbCdEf123_-/hqdefault.jpg?sqp=resize&rs=signature&v=cache",
    "https://i.ytimg.com/vi_webp/AbCdEf123_-/hqdefault.webp?v=cache#image",
    "https://img.youtube.com/vi/AbCdEf123_-/0.jpg?v=cache",
  ]) {
    const parsed = new URL(url);
    parsed.search = "";
    assert.equal(cleanSnsPasteText(`サムネイル（${url}）。`), `サムネイル（${parsed.href}）。`);
  }
});

test("YouTube動画のvや他サービスの署名・画像指定はサムネイルの不要クエリとして除去しない", () => {
  for (const url of [
    "https://www.youtube.com/watch?v=AbCdEf123_-&t=30",
    "https://cdn.example.test/vi/AbCdEf123_-/hqdefault.jpg?v=keep&sqp=keep&rs=keep",
    "https://i.ytimg.com.evil.test/vi/AbCdEf123_-/hqdefault.jpg?v=keep",
    "https://i.ytimg.com/sb/AbCdEf123_-/storyboard3_L0/default.jpg?sqp=keep&sigh=signature",
    "https://i.ytimg.com/other/image.jpg?v=keep",
  ])
    assert.equal(cleanSnsPasteText(url), url);
});

test("ニコニコ・Instagram・TikTokの画像識別・署名クエリを保持する", () => {
  for (const url of [
    "https://goptim.video.nimg.jp/thumbnail/1280x720?b=p&bs=54&i=9&s=blur&key=signature",
    "https://scontent-nrt1-1.cdninstagram.com/v/t51.71878-15/image.jpg?stp=cmp1_dst-jpg&_nc_ohc=keep&_nc_oc=keep&_nc_ht=keep&_nc_gid=keep&_nc_ss=keep&oh=signature&oe=6AE8F16B",
    "https://p16-common-sign.tiktokcdn.com/tos-maliva-p-0068/cover~tplv-tiktokx-origin.image?x-expires=1793437200&x-signature=a%2Fb%3D",
  ])
    assert.equal(cleanSnsPasteText(`${url}&utm_source=share`), url);
});

test("Instagram・TikTokの画像から検証済みの不要キーだけを省き、署名の表記を保持する", () => {
  const instagram = "https://scontent-nrt1-1.cdninstagram.com/v/t51.71878-15/image.jpg";
  const tiktok = "https://p16-common-sign.tiktokcdn.com/tos-maliva-p-0068/cover~tplv-tiktokx-origin.image";
  assert.equal(
    cleanSnsPasteText(`${instagram}?stp=crop&_nc_cat=108&ccb=7-5&_nc_sid=share&efg=extra&_nc_zt=23&oh=a%2Fb%3D&oe=123`),
    `${instagram}?stp=crop&oh=a%2Fb%3D&oe=123`,
  );
  assert.equal(
    cleanSnsPasteText(`${tiktok}?dr=1&x-expires=123&x-signature=a%2Fb%3D&t=2&ps=3&shp=4&shcp=5&idc=my2`),
    `${tiktok}?x-expires=123&x-signature=a%2Fb%3D`,
  );
  for (const url of [
    "https://cdninstagram.com.evil.test/v/image.jpg?_nc_cat=keep&ccb=keep",
    "https://scontent-nrt1-1.cdninstagram.com/other/image.jpg?_nc_cat=keep",
    "https://tiktokcdn.com.evil.test/tos-maliva-p-0068/image.jpg?t=keep&dr=keep",
    "https://example.test/image.jpg?t=keep&dr=keep&ps=keep",
  ])
    assert.equal(cleanSnsPasteText(url), url);
});
