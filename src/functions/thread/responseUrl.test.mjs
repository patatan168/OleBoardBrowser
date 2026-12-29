/** 本文リンクと丸印の分類、および掲示板リンクのレス指定を検証する。 */

import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import * as bbsThreadLocation from "../board/bbsThreadLocation.ts";
import * as eddist from "../board/eddist.ts";
import * as machi from "../board/machi.ts";
import * as mediaUrl from "../media/mediaUrl.ts";
import * as httpUrl from "../url/httpUrl.ts";

const { classifyResponseLinkMarkerUrl, classifyResponseUrl, getThreadViewUrl } = loadTypeScriptModule(
  new URL("./responseUrl.ts", import.meta.url),
  {
    "@/functions/board/bbsThreadLocation": bbsThreadLocation,
    "@/functions/board/eddist": eddist,
    "@/functions/board/machi": machi,
    "@/functions/media/mediaUrl": mediaUrl,
    "@/functions/url/httpUrl": httpUrl,
  },
  { URL },
);

test("丸印の優先候補を絞るときも、サービスの完全なホストと正規化が必要なURLを判定する", () => {
  const boards = new Set();
  for (const [url, kind] of [
    ["HTTPS://WWW.MOBILE.X.COM:443/user/status/123", "x"],
    ["ttps://WWW.M.YOUTUBE.COM/watch?v=abc", "youtube"],
    ["https://example.com@%78.com/status/123", "x"],
    ["https://ＹＯＵＴＵ．ＢＥ/abc", "youtube"],
    ["https://youtube.com.example.org/abc", undefined],
    ["https://www.x.com@ordinary.example.org/abc", undefined],
    ["https://ordinary.example.org/abc?next=https://x.com", undefined],
    ["https://www.x.com:65536/status/123", undefined],
  ]) {
    assert.equal(classifyResponseLinkMarkerUrl(url, boards, 1)?.kind, kind, url);
    assert.equal(classifyResponseLinkMarkerUrl(url, boards, 2)?.kind, kind, url);
  }
  assert.equal(classifyResponseLinkMarkerUrl("https://example.org/photo.png", boards, 1)?.mediaType, "image");
  assert.equal(classifyResponseLinkMarkerUrl("https://example.org/photo.png", boards, 2), null);
});

test("同じ内容の板一覧は配列が作り直されてもURL解析を繰り返さず、変更時は古い板を引き継がない", () => {
  let parses = 0;
  class CountingURL extends URL {
    constructor(value) {
      parses++;
      super(value);
    }
  }
  const { classifyResponseUrl: classifyWithCounting, getOrCreateKnownBoardUrlSet } = loadProjectModule(
    new URL("./responseUrl.ts", import.meta.url),
    {},
    { URL: CountingURL },
  );
  const urls = Object.freeze(["http://example.com/one?q=1", "https://example.com/one/#fragment", "invalid"]);
  const first = getOrCreateKnownBoardUrlSet(urls);
  assert.deepEqual([...first], ["https://example.com/one/"]);
  assert.equal(parses, 3);
  for (let i = 0; i < 50; i++) assert.equal(getOrCreateKnownBoardUrlSet(urls), first);
  assert.equal(parses, 3, "同一の板一覧は、スレッドを開き直しても全件解析しない");
  for (let i = 0; i < 10; i++) assert.equal(getOrCreateKnownBoardUrlSet(Object.freeze([...urls])), first);
  assert.equal(parses, 3, "同じURL列を持つ新しい配列でも再解析しない");
  const changed = getOrCreateKnownBoardUrlSet(Object.freeze(["https://example.com/two/"]));
  assert.equal(parses, 4);
  assert.equal(changed.has("https://example.com/one/"), false);
  assert.equal(changed.has("https://example.com/two/"), true);
  const mutable = ["https://example.com/two/"];
  assert.equal(getOrCreateKnownBoardUrlSet(mutable), changed);
  mutable[0] = "https://example.com/three/";
  const updated = getOrCreateKnownBoardUrlSet(mutable);
  assert.equal(updated.has("https://example.com/two/"), false);
  assert.equal(updated.has("https://example.com/three/"), true);

  parses = 0;
  assert.equal(classifyWithCounting("https://example.com/article", updated).kind, "other");
  assert.equal(classifyWithCounting("https://example.com/photo.png?name=test", updated).mediaType, "image");
  assert.equal(
    classifyWithCounting("https://kanto.machi.to/bbs/read.cgi/kanto/1234567890/234", updated).boardDestination
      .initialResponseNumber,
    234,
  );
  assert.equal(parses, 3, "通常・画像・スレッドの各リンクにURL解析を1回ずつ使う");
});

const cases = [
  ["https://example.com/test/read.cgi/news/1234567890/", "https://example.com/news/"],
  ["https://itest.5ch.io/mevius/test/read.cgi/news/1234567890/", "https://mevius.5ch.io/news/"],
  ["https://jbbs.shitaraba.net/bbs/read.cgi/game/123/1234567890/", "https://jbbs.shitaraba.net/game/123/"],
  ["https://jbbs.livedoor.jp/bbs/rawmode.cgi/game/123/1234567890/", "https://jbbs.shitaraba.net/game/123/"],
  ["https://kanto.machi.to/bbs/read.cgi/kanto/1234567890/", "https://machi.to/kanto/"],
  ["https://machi.to/bbs/offlaw.cgi/2/kanto/1234567890/", "https://machi.to/kanto/"],
  ["https://bbs.eddibb.cc/liveedge/1234567890/", "https://bbs.eddibb.cc/liveedge/"],
  ["https://bbs.eddibb.cc/test/read.cgi/liveedge/1234567890/", "https://bbs.eddibb.cc/liveedge/"],
];

test("括弧と後続本文を移動先やコピー用URLに含めず、URL内の対応する括弧は保つ", () => {
  for (const suffix of [")説明", "）説明", "】", "]", "}"]) {
    const url = "https://example.com/a_(b)";
    const result = classifyResponseUrl(url + suffix, new Set());
    assert.equal(result.url, url);
    assert.equal(result.targetUrl, url);
    assert.equal(result.suffix, suffix);
  }
});
for (const [base, boardUrl] of cases) {
  test(`レス番号付きリンクを正規スレッドと移動先へ分離する: ${base}`, () => {
    for (const suffix of ["234", "234/", "234n", "234-250", "234-", "234,250", "#234", "#res234"]) {
      const result = classifyResponseUrl(base + suffix, new Set());
      assert.equal(result.kind, "board");
      assert.equal(result.boardDestination.boardUrl, boardUrl);
      assert.equal(result.boardDestination.initialResponseNumber, 234, suffix);
      assert.equal(result.boardDestination.threadUrl, getThreadViewUrl(base));
      assert.equal(result.boardDestination.threadKey, "1234567890");
    }
  });
}
test("レス指定のないURL・末尾50件・不正な指定は初期レスを指定しない", () => {
  for (const suffix of ["", "l50", "0", "-10", "9007199254740992", "234garbage", "#0", "?res=234"]) {
    const destination = classifyResponseUrl(cases[0][0] + suffix, new Set()).boardDestination;
    assert.equal(destination.type, "thread");
    assert.equal(destination.initialResponseNumber, undefined, suffix);
  }
  assert.equal(
    classifyResponseUrl("https://example.com/news/dat/1234567890.dat", new Set()).boardDestination
      .initialResponseNumber,
    undefined,
  );
});
test("h省略・HTTP・文末記号の補正後にも移動先を保持する", () => {
  const result = classifyResponseUrl("ttp://example.com/test/read.cgi/news/1234567890/234。", new Set());
  assert.equal(result.boardDestination.initialResponseNumber, 234);
  assert.equal(result.boardDestination.threadUrl, "http://example.com/test/read.cgi/news/1234567890/");
  assert.equal(result.suffix, "。");
});

test("板一覧を使う場合も上位候補のない通常URLを同期パースせず、板とスレッドを判定する", () => {
  let count = 0;
  class CountedURL extends URL {
    constructor(value) {
      super(value);
      count++;
    }
  }
  const { classifyResponseLinkMarkerUrl: classify } = loadProjectModule(
    new URL("./responseUrl.ts", import.meta.url),
    {},
    { URL: CountedURL },
  );
  const boards = new Set(["https://bbs.example.test/news/"]);
  for (let i = 0; i < 100; i++) {
    assert.equal(classify(`https://example.test/path/${i}`, boards, 1), null);
    assert.equal(classify(`https://media.test/${i}.jpg`, boards, 4), null);
  }
  assert.equal(count, 0);
  assert.equal(classify("http://bbs.example.test/news?x=1", boards, 4).kind, "board");
  assert.equal(classify("https://other.test/test/read.cgi/news/123/", boards, 4).kind, "board");
});
