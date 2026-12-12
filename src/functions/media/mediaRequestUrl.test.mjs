/** URL候補の絞り込みで取得先・ヘッダー・Web proxyの適用範囲を変えない。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";

/** URL解析数を数え、通信せず各プラットフォームの取得元を評価する。 */
function runtime(os = "android") {
  let parses = 0;
  class ObservedURL extends URL {
    constructor(...args) {
      super(...args);
      parses++;
    }
  }
  const api = loadTypeScriptModule(
    new URL("./mediaRequestUrl.ts", import.meta.url),
    {
      "react-native": { Platform: { OS: os } },
      "@/functions/media/mediaUrl": { getHttpsMediaUrl: (url) => url.replace(/^http:\/\//i, "https://") },
      "@/functions/thread/responseLayoutTestMediaRegistry": { getResponseLayoutTestMedia: () => undefined },
    },
    { URL: ObservedURL },
  );
  return {
    api,
    get parses() {
      return parses;
    },
  };
}

test("無関係な通常の画像URLではCatbox用のURL解析を行わない", () => {
  const r = runtime();
  assert.equal(
    r.api.getMediaImageSource("https://media.example.test/photo.jpg"),
    "https://media.example.test/photo.jpg",
  );
  assert.equal(r.parses, 0, "サムネイルの再mountで不要な同期解析を繰り返さない");
});

test("正規化されるCatboxホストも同じネイティブ用ヘッダーを使う", () => {
  const r = runtime();
  for (const url of [
    "https://files.catbox.moe/sample.jpg",
    "http://litter.catbox.moe/sample.jpg",
    "https://FILES.CATBOX.MOE:443/sample.jpg",
    "https://user:password@files.catbox.moe/sample.jpg",
    "https://files.%63atbox.moe/sample.jpg",
    "https://files.ca\ttbox.moe/sample.jpg",
    "https://ｆｉｌｅｓ．ｃａｔｂｏｘ．ｍｏｅ/sample.jpg",
  ])
    assert.equal(r.api.getMediaRequestHeaders(url)?.["User-Agent"], "OleBoardBrowser/1.0", url);
});

test("似たホスト・userinfo・パス中のサービス名へヘッダーを送らない", () => {
  const r = runtime();
  for (const url of [
    "https://files.catbox.moe.example.test/sample.jpg",
    "https://files.catbox.moe@media.example.test/sample.jpg",
    "https://media.example.test/files.catbox.moe",
    "https://media.example.test/?next=https://files.catbox.moe/",
    "ftp://files.catbox.moe/sample.jpg",
    "not-a-url",
  ])
    assert.equal(r.api.getMediaRequestHeaders(url), undefined, url);
});

test("Webは対象の取得だけをproxyへ送り、ネイティブ用ヘッダーを使わない", () => {
  const r = runtime("web");
  const url = "https://files.catbox.moe/sample.jpg";
  assert.equal(r.api.getMediaImageSource(url), `/proxy?url=${encodeURIComponent(url)}`);
  assert.equal(r.api.getMediaRequestHeaders(url), undefined);
  assert.equal(
    r.api.getMediaImageSource("http://media.example.test/photo.jpg"),
    "https://media.example.test/photo.jpg",
  );
});

test("ホスト各位置のpercent・全角・タブ表記でも正規化後の対象を落とさない", () => {
  const r = runtime();
  for (const host of ["files.catbox.moe", "litter.catbox.moe"]) {
    for (let index = 0; index < host.length; index++) {
      const character = host[index];
      const variants = [
        `${host.slice(0, index)}%${character.charCodeAt(0).toString(16)}${host.slice(index + 1)}`,
        `${host.slice(0, index)}${String.fromCharCode(character.charCodeAt(0) + 0xfee0)}${host.slice(index + 1)}`,
        `${host.slice(0, index)}\t${host.slice(index)}`,
      ];
      for (const variant of variants) {
        const url = `https://${variant}/sample.jpg`;
        assert.equal(new URL(url).hostname, host, "正規化で同じホストになる検証入力");
        assert.equal(r.api.getMediaRequestHeaders(url)?.["User-Agent"], "OleBoardBrowser/1.0", url);
      }
    }
  }
});
