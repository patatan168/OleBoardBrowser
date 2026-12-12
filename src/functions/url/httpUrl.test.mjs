/** 本文URLと周囲の括弧・文末記号の分離を検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { containsSchemeLessHttpUrl, matchHttpUrls, normalizeIncompleteHttpUrl, splitHttpUrlSuffix } from "./httpUrl.ts";

test("省略URLの候補絞り込み後も、大文字やUnicodeの大小文字とURL境界を検査する", () => {
  assert.equal(containsSchemeLessHttpUrl("画像です PＢS.TWIMG.COM/media/photo.jpg"), false);
  assert.equal(containsSchemeLessHttpUrl("画像です PBſ.TWIMG.COM/media/photo.jpg"), true);
  assert.equal(containsSchemeLessHttpUrl("画像です //I.IMGUR.COM/photo.jpg"), true);
  assert.equal(containsSchemeLessHttpUrl("https://i.imgur.com/photo.jpg"), false);
  assert.equal(containsSchemeLessHttpUrl("https://example.com/photo.jpg 資料"), false);
});

test("スキーム位置からの走査は、印字文字・Unicode・不完全なURLを従来の境界で分離する", () => {
  const text =
    "http:// 日本語 ttps://example.org/a(1).jpg! https://example.org/café。https://example.org/a2️⃣次 httpſ://example.org/a";
  const urls = [
    "ttps://example.org/a(1).jpg",
    "https://example.org/café",
    "https://example.org/a",
    "httpſ://example.org/a",
  ];
  assert.deepEqual(
    Array.from(matchHttpUrls(text), (match) => [match.index, match[0]]),
    urls.map((url) => [text.indexOf(url), url]),
  );
});

test("半角・全角の括弧をURLから除き、続く本文や別URLを取り込まない", () => {
  for (const [open, close] of [
    ["(", ")"],
    ["（", "）"],
    ["[", "]"],
    ["［", "］"],
    ["{", "}"],
    ["｛", "｝"],
    ["「", "」"],
    ["『", "』"],
    ["【", "】"],
    ["〈", "〉"],
    ["《", "》"],
    ["〔", "〕"],
    ["｢", "｣"],
  ]) {
    const body = `${open}https://example.com/a${close}説明${open}ttps://example.com/b${close}`;
    const matches = [...matchHttpUrls(body)];
    assert.deepEqual(
      matches.map((match) => match[0]),
      ["https://example.com/a", "ttps://example.com/b"],
      body,
    );
    for (const match of matches) assert.equal(body.slice(match.index, match.index + match[0].length), match[0]);
  }
});

test("URL内で対応する半角括弧・IPv6・符号化済み括弧を残す", () => {
  for (const url of [
    "https://example.com/a_(b)",
    "https://example.com/a_(b_(c))",
    "https://[2001:db8::1]/a?key[]=value",
    "https://example.com/a%EF%BC%89b%28c%29",
    "https://example.com/%E6%97%A5%E6%9C%AC%E8%AA%9E?q=%E8%AA%9E%E5%8F%A5",
  ]) {
    assert.deepEqual(splitHttpUrlSuffix(`${url})。`), { url, suffix: ")。" });
    assert.deepEqual(
      [...matchHttpUrls(`(${url})。`)].map((match) => match[0]),
      [url],
    );
  }
});

test("直後の日本語・絵文字を本文へ残し、後続のURLもUTF-16位置を保って抽出する", () => {
  for (const suffix of ["説明", "ひらがな", "カタカナ", "ﾃｽﾄ", "😀", "👩🏽‍💻", "🇯🇵", "1️⃣", "#️⃣", "(説明)", "[😀]"]) {
    const url = "https://example.com/image.jpg";
    assert.deepEqual(splitHttpUrlSuffix(url + suffix), { url, suffix });
    const body = `${url}${suffix}https://example.com/next.png続き`;
    const matches = [...matchHttpUrls(body)];
    assert.deepEqual(
      matches.map((m) => m[0]),
      [url, "https://example.com/next.png"],
    );
    for (const m of matches) assert.equal(body.slice(m.index, m.index + m[0].length), m[0]);
  }
});

test("スキーム省略は既知サービスの完全なホストだけ認め、HTTPSへ補完する", () => {
  for (const url of [
    "youtube.com/watch?v=dQw4w9WgXcQ",
    "www.youtube.com/shorts/dQw4w9WgXcQ",
    "m.youtube.com/watch?v=dQw4w9WgXcQ",
    "youtu.be/dQw4w9WgXcQ",
    "x.com/example/status/123",
    "twitter.com/example/status/123",
    "i.imgur.com/abcde.jpg",
    "imgur.com/abcde",
    "gyazo.com/0123456789abcdef0123456789abcdef",
    "pbs.twimg.com/media/test.jpg",
  ]) {
    assert.deepEqual(
      [...matchHttpUrls(`紹介${url}😀説明`)].map((m) => m[0]),
      [url],
    );
    assert.equal(normalizeIncompleteHttpUrl(url), `https://${url}`);
  }
  assert.equal(normalizeIncompleteHttpUrl("ttps://example.com/a"), "https://example.com/a");
  assert.equal(normalizeIncompleteHttpUrl("example.com/a"), "example.com/a");
  assert.deepEqual(
    [...matchHttpUrls("//youtu.be/dQw4w9WgXcQ動画")].map((m) => m[0]),
    ["//youtu.be/dQw4w9WgXcQ"],
  );
  assert.equal(normalizeIncompleteHttpUrl("//youtu.be/dQw4w9WgXcQ"), "https://youtu.be/dQw4w9WgXcQ");
});

test("似たホスト・メール・パスの一部・資格情報をスキーム省略URLと誤認しない", () => {
  for (const value of [
    "example.com/a",
    "notyoutube.com/a",
    "evil-youtube.com/a",
    "sub.youtube.com/a",
    "youtube.com.evil.example/a",
    "youtube.com@evil.example/a",
    "user@youtube.com",
    "example.com/youtube.com/a",
    "youtube.com:password@evil.example/a",
    "youtube.com%2eevil.example/a",
  ]) {
    assert.deepEqual([...matchHttpUrls(value)], [], value);
    assert.equal(normalizeIncompleteHttpUrl(value), value);
  }
  assert.deepEqual(
    [...matchHttpUrls("https://evil.example/?next=youtube.com/watch?v=123")].map((m) => m[0]),
    ["https://evil.example/?next=youtube.com/watch?v=123"],
  );
});

test("URL走査を途中で別本文の走査と交互に進めても、それぞれの位置を保つ", () => {
  const first = matchHttpUrls("https://example.com/a説明youtu.be/dQw4w9WgXcQ😀");
  const second = matchHttpUrls("画像i.imgur.com/abcde.jpg続きhttps://example.com/b");
  assert.equal(first.next().value[0], "https://example.com/a");
  assert.equal(second.next().value[0], "i.imgur.com/abcde.jpg");
  assert.equal(first.next().value[0], "youtu.be/dQw4w9WgXcQ");
  assert.equal(second.next().value[0], "https://example.com/b");
  assert.equal(first.next().done, true);
  assert.equal(second.next().done, true);
});

test("全角括弧と従来の文末記号を直接渡した場合も分離する", () => {
  assert.deepEqual(splitHttpUrlSuffix("https://example.com/a）説明"), {
    url: "https://example.com/a",
    suffix: "）説明",
  });
  assert.deepEqual(splitHttpUrlSuffix("https://example.com/a、。!！?？"), {
    url: "https://example.com/a",
    suffix: "、。!！?？",
  });
});
