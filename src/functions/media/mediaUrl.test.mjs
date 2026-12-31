/** メディアURLの分類と表示先の回帰を検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  classifyMediaUrl,
  countNegativeMediaWarnings,
  createMediaLayoutHint,
  extractMediaLinks,
  getImageAnimationHint,
  hasNegativeMediaWarning,
  isAnimatedImageCandidateUrl,
  isAnimatedImageUrl,
  isGifImageUrl,
  summarizeMediaLinks,
  summarizeMediaLinksFromRanges,
} from "./mediaUrl.ts";

test("日本語・絵文字が密着した画像と、省略スキームの画像・動画を同じ判定で抽出する", () => {
  const body = "https://example.com/one.jpg画像😀i.imgur.com/abcde.png👍youtu.be/dQw4w9WgXcQ動画";
  assert.deepEqual(
    extractMediaLinks(body).map((m) => [m.url, m.type]),
    [
      ["https://example.com/one.jpg", "image"],
      ["https://i.imgur.com/abcde.png", "image"],
      ["https://youtu.be/dQw4w9WgXcQ", "video"],
    ],
  );
  assert.deepEqual(summarizeMediaLinks("i.imgur.com/abcde.png画像"), { hasImage: true, hasMedia: true });
  assert.deepEqual(summarizeMediaLinks("youtu.be/dQw4w9WgXcQ😀"), { hasImage: false, hasMedia: true });
  assert.deepEqual(summarizeMediaLinksFromRanges(body, [0, body.length]) ?? summarizeMediaLinks(body), {
    hasImage: true,
    hasMedia: true,
  });
  assert.deepEqual(
    summarizeMediaLinksFromRanges("i.imgur.com/abcde.png画像", []) ?? summarizeMediaLinks("i.imgur.com/abcde.png画像"),
    { hasImage: true, hasMedia: true },
  );
  assert.equal(extractMediaLinks("i.imgur.com/abcde.png画像 https://i.imgur.com/abcde.png😀").length, 1);
});

test("括弧付きメディアは本文の続きと分離し、抽出・高さ推定・native範囲で一致する", () => {
  for (const [open, close] of [
    ["(", ")"],
    ["（", "）"],
    ["【", "】"],
  ]) {
    const image = "https://example.com/image_(1).jpg";
    const video = "https://example.com/movie.mp4";
    const body = `${open}${image}${close}説明${open}${video}${close}`;
    assert.deepEqual(
      extractMediaLinks(body).map((link) => link.url),
      [image, video],
    );
    assert.deepEqual(summarizeMediaLinks(body), { hasImage: true, hasMedia: true });
    const ranges = [...body.matchAll(/h?ttps?:\/\/[^\s<>"']+/gi)].flatMap((match) => [
      match.index,
      match.index + match[0].length,
    ]);
    assert.deepEqual(
      summarizeMediaLinksFromRanges(body, ranges) ?? summarizeMediaLinks(body),
      summarizeMediaLinks(body),
    );
  }
});

test("nativeが括弧の後の別URLまで一範囲に含めた場合は本文走査へ戻す", () => {
  const body = "https://example.com/page）説明（https://example.com/image.jpg）";
  assert.equal(summarizeMediaLinksFromRanges(body, [0, body.length]), null);
  assert.deepEqual(summarizeMediaLinks(body), { hasImage: true, hasMedia: true });
});

test("省略URLと画像の間に区切りがある場合だけ、画像を独立した範囲として採用する", () => {
  const image = "https://example.com/image.jpg";
  const video = "youtu.be/abcdefghijk?next=";
  const combined = video + image;
  const separated = `${video} ${image}`;
  assert.equal(summarizeMediaLinksFromRanges(combined, [video.length, combined.length]), null);
  assert.deepEqual(summarizeMediaLinks(combined), { hasImage: false, hasMedia: true });
  assert.deepEqual(summarizeMediaLinksFromRanges(separated, [video.length + 1, separated.length]), {
    hasImage: true,
    hasMedia: true,
  });
});

test("初期高さ用の候補除外は通常リンク・正規化されるURLでも精密分類と一致する", () => {
  const urls = [
    "https://example.com/thread/123",
    "https://example.com/image.jpg!",
    "https://example.com/video.gifv",
    "https://example.com/image?fm=png",
    "https://example.com/image?%66m=png",
    "https://example.com/image?format=%70ng",
    "https://youtu.be/abcdefghijk",
    "https://%79outube.com/watch?v=abcdefghijk",
    "https://ｙｏｕｔｕｂｅ.com/watch?v=abcdefghijk",
    "https://imgur.com/abcde",
    "https://imgur.example.com/abcde",
    "https://video.twimg.com/tweet_video/abcde.mp4",
    "https://example.com/a.jpeg/not-media",
    "https://i.imgur.com/abcde.jpg",
    "HTTP://I.IMGUR.COM/abcde.PNG?download=1",
    "https://pbs.twimg.com/media/abcde.jpg#image",
    "https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg",
    "https://i.imgur.com/abcde.jpg/other",
    "https://i.imgur.com/abcde.jpgx",
    "https://i.imgur.com/abcde.jpg!",
    "https://i.imgur.com/abcde.jpg/../other",
    "https://i.imgur.com.evil.example/abcde.jpg/other",
    "https://i.imgur.com:99999/abcde.jpg",
    "https://youtu.be/abcdefghijk/image.jpg",
    "https://www.m.youtube.com:443/shorts/abcdefghijk/cover.jpg",
    "https://127.0.0.1:18793/img/0.jpg?t=fixture",
    "https://127.0.0.1:99999/img/0.jpg",
    "https://999.0.0.1/img/0.jpg",
    "https://cdn.example.test/album/cover.WEBP#preview",
  ];
  for (const url of urls) {
    const media = classifyMediaUrl(url);
    assert.deepEqual(
      summarizeMediaLinksFromRanges(url, [0, url.length]),
      { hasImage: media?.type === "image", hasMedia: media !== null },
      url,
    );
  }
});

test("GIFとAPNGだけを一覧の静止サムネイル対象にする", () => {
  assert.equal(isAnimatedImageUrl("https://example.com/animated.gif"), true);
  assert.equal(isAnimatedImageUrl("https://example.com/image?format=gif"), true);
  assert.equal(isAnimatedImageUrl("https://example.com/image?format=%67if"), true);
  assert.equal(isAnimatedImageUrl("https://example.com/image.aP\nNg"), true);
  assert.equal(isAnimatedImageUrl("https://example.com/image?fm=apng"), true);
  assert.equal(isAnimatedImageUrl("https://example.com/movie.gifv"), false);
  assert.equal(isAnimatedImageUrl("https://example.com/image.webp"), false);
  assert.equal(isAnimatedImageUrl("not-a-url"), false);
});

test("Android専用形式判定はGIF・PNG・WebP・AVIF候補に限定する", () => {
  for (const url of [
    "https://example.com/image.png",
    "https://example.com/image.webp",
    "https://example.com/image.avif",
    "https://example.com/image.gif",
  ]) {
    assert.equal(isAnimatedImageCandidateUrl(url), true);
  }
  assert.equal(isAnimatedImageCandidateUrl("https://example.com/image.jpg"), false);
});

test("GIF URLの判定はAPNG・gifvを通常のGIFから区別する", () => {
  assert.equal(isGifImageUrl("https://example.com/animated.gif"), true);
  assert.equal(isGifImageUrl("https://example.com/image?format=gif"), true);
  assert.equal(isGifImageUrl("https://example.com/image.apng"), false);
  assert.equal(isGifImageUrl("https://example.com/movie.gifv"), false);
});

test("Xのtweet_video MP4は公式静止画をサムネイルに使う", () => {
  assert.deepEqual(classifyMediaUrl("https://video.twimg.com/tweet_video/TestVideo000001.mp4"), {
    url: "https://video.twimg.com/tweet_video/TestVideo000001.mp4",
    previewUrl: "https://pbs.twimg.com/tweet_video_thumb/TestVideo000001.jpg",
    type: "video",
    previewType: "image",
    openInApp: true,
  });
  assert.equal(
    classifyMediaUrl("https://video.twimg.com.evil.example/tweet_video/TestVideo000001.mp4")?.previewType,
    "video",
  );
});

test("Xのformat付き画像はサムネイルと同じURLをアプリ内で開く", () => {
  const url = "https://pbs.twimg.com/media/TestImage000001?format=jpg&name=large";
  assert.deepEqual(classifyMediaUrl(url), {
    url,
    previewUrl: url,
    type: "image",
    previewType: "image",
    openInApp: true,
  });
  assert.equal(classifyMediaUrl("https://pbs.twimg.com.evil.example/media/id?format=jpg&name=large")?.openInApp, false);
});

test("拡張子なしのImgur単一画像は直接画像URLでアプリ内ビューアーを開く", () => {
  for (const url of [
    "https://imgur.com/Demo123",
    "https://www.imgur.com/Demo123",
    "https://m.imgur.com/Demo123",
    "https://i.imgur.com/Demo123",
    "https://imgur.com/Demo123/?share=1#image",
    "http://imgur.com/Demo123",
  ]) {
    assert.deepEqual(classifyMediaUrl(url), {
      url,
      previewUrl: "https://i.imgur.com/Demo123.jpg",
      type: "image",
      previewType: "image",
      openInApp: true,
    });
  }
});

test("未対応の拡張子なしURLを単一画像として扱わない", () => {
  for (const url of [
    "https://example.com/Demo123",
    "https://imgur.com.evil.example/Demo123",
    "https://imgur.com/user/Demo123",
  ]) {
    assert.equal(classifyMediaUrl(url), null);
  }
});

test("imgurアルバムURLは拡張子付きでもアルバム解決にする", () => {
  for (const url of [
    "https://imgur.com/a/7MTtbCN.mp4",
    "https://imgur.com/a/lmF2gjz.png",
    "https://www.imgur.com/a/7MTtbCN.webm?share=1#image",
    "http://m.imgur.com/a/7MTtbCN.gifv",
  ]) {
    const media = classifyMediaUrl(url);
    assert.ok(media);
    assert.equal(media.previewResolver, "imgurAlbum");
    assert.equal(media.openInApp, false);
    assert.equal(media.type, "image");
  }
});

test("初期レイアウト用の要約は画像と動画を区別する", () => {
  assert.deepEqual(summarizeMediaLinks("本文だけ"), { hasImage: false, hasMedia: false });
  assert.deepEqual(summarizeMediaLinks("https://example.com/page"), { hasImage: false, hasMedia: false });
  assert.deepEqual(summarizeMediaLinks("https://example.com/movie.mp4"), { hasImage: false, hasMedia: true });
  assert.deepEqual(summarizeMediaLinks("ttps://example.com/movie.mp4\nhttps://example.com/image.webp"), {
    hasImage: true,
    hasMedia: true,
  });
});

test("nativeのUTF-16 URL範囲でも既存メディア分類と同じ要約になる", () => {
  const bodies = [
    "😀 https://example.com/page",
    "ttps://example.com/movie.mp4 と https://example.com/image.webp",
    "https://youtu.be/dQw4w9WgXcQ",
    "https://imgur.com/a/lmF2gjz.png",
    "https://gyazo.com/0123456789abcdef0123456789abcdef",
    "https://pbs.twimg.com/media/id?format=jpg&name=large",
    "https://video.twimg.com.evil.example/tweet_video/TestVideo000001.mp4",
  ];
  for (const body of bodies) {
    const ranges = [...body.matchAll(/h?ttps?:\/\/[^\s<>"']+/gi)].flatMap((match) => [
      match.index,
      match.index + match[0].length,
    ]);
    const rangedSummary = summarizeMediaLinksFromRanges(body, ranges);
    assert.deepEqual(rangedSummary, summarizeMediaLinks(body));
    assert.equal(createMediaLayoutHint(rangedSummary), createMediaLayoutHint(summarizeMediaLinks(body)));
  }
});

test("native境界fixtureの手動UTF-16範囲は省略h・大小文字・終端記号を保つ", () => {
  const body = "😀HTTP://example.com/image.jpg、 TTPS://example.com/movie.mp4\u00a0https://example.com/page<末尾";
  const candidates = ["HTTP://example.com/image.jpg、", "TTPS://example.com/movie.mp4", "https://example.com/page"];
  const ranges = candidates.flatMap((candidate) => {
    const start = body.indexOf(candidate);
    return [start, start + candidate.length];
  });

  assert.deepEqual(summarizeMediaLinksFromRanges(body, ranges), summarizeMediaLinks(body));
  assert.deepEqual(summarizeMediaLinksFromRanges(body, ranges), { hasImage: true, hasMedia: true });
});

test("壊れたnative URL範囲は本文走査へ戻せるようnullにする", () => {
  const body = "本文 https://example.com/image.jpg";

  assert.equal(summarizeMediaLinksFromRanges(body, [3]), null);
  assert.equal(summarizeMediaLinksFromRanges(body, [0, body.length + 1]), null);
  assert.equal(summarizeMediaLinksFromRanges(body, [0, 2]), null);
});

test("注意画像集計はDAT解析済みの結果だけを使い本文を再走査しない", () => {
  assert.deepEqual(
    countNegativeMediaWarnings([
      { body: "グロ >>1", index: 2, negativeWarningTargets: null },
      { body: "本文", index: 3, negativeWarningTargets: [1] },
    ]),
    new Map([[1, 1]]),
  );
  assert.deepEqual(countNegativeMediaWarnings([{ body: "グロ >>1", index: 2 }]), new Map());
});

test("注意語は否定されたグロとグローバルを除外し、同じ本文の別の注意語を拾う", () => {
  for (const word of [
    "グロ",
    "死ね",
    "閲覧注意",
    "見るな",
    "見ない方がいい",
    "見ないほうがいい",
    "開くな",
    "死体",
    "蓮コラ",
    "スカトロ",
    "ブラクラ",
  ]) {
    assert.equal(hasNegativeMediaWarning(`>>4 グロじゃない\n${word}！`), true, word);
  }
  assert.equal(hasNegativeMediaWarning("グロくない グロではない グロじゃない グローバル"), false);
  assert.equal(hasNegativeMediaWarning("グローバル これはグロ"), true);
});

test("同じ画像URLの判定を共有しても直前の省略URLの一部なら本文の再走査に戻す", () => {
  const known = new Set();
  const image = "https://example.com/image.jpg";
  const prefix = "youtu.be/abcdefghijk?next=";
  const classify = (before) =>
    summarizeMediaLinksFromRanges(before + image, [before.length, before.length + image.length], known);
  assert.equal(classify("").hasImage, true);
  assert.equal(known.has(image), true);
  assert.equal(classify(prefix), null);
  assert.equal(classify(`${prefix} `).hasImage, true);
  for (let i = 0; i < 100; i++) {
    const url = `${image}?i=${i}`;
    summarizeMediaLinksFromRanges(url, [0, url.length], known);
  }
  assert.ok(known.size <= 64);
});

test("ビューアーはクエリと拡張子の競合時もGIFのフレーム判定を優先する", () => {
  assert.equal(getImageAnimationHint("https://example.com/file.APNG?fm=%67IF"), "gif");
  assert.equal(getImageAnimationHint("https://example.com/file.gif?format=apng"), "gif");
  assert.equal(getImageAnimationHint("https://example.com/file.png?fm=APNG"), "apng");
  assert.equal(getImageAnimationHint("https://example.com/file?format=%77ebp"), "candidate");
  assert.equal(getImageAnimationHint("https://example.com/gif.jpg"), null);
});
