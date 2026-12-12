/** URLの除外と本文の幅を保ち、AAの縮小率とキャッシュを確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateAsciiArtLayout,
  createAsciiArtLayoutCache,
  measureLongestAsciiArtLine,
} from "./asciiArtLayoutCore.ts";
import { getTextarAdvanceRatio } from "./textarAdvance.ts";

const smallArt = "  ┌────┐\n  │ ／＼ │\n  └────┘";

test("日本語・絵文字の幅を残し、スキーム省略URLもAAの幅から除く", () => {
  const text = "漢字😀説明";
  assert.equal(
    measureLongestAsciiArtLine(`https://example.com/a.jpg漢字😀youtu.be/dQw4w9WgXcQ説明`, getTextarAdvanceRatio),
    measureLongestAsciiArtLine(text, getTextarAdvanceRatio),
  );
  assert.equal(measureLongestAsciiArtLine("i.imgur.com/abcde.jpg", getTextarAdvanceRatio), 1);
});

test("長いURLを添えてもAA本体の文字サイズを縮めない", () => {
  const expected = calculateAsciiArtLayout(smallArt, 300, getTextarAdvanceRatio);
  assert.equal(expected.fontSize, 16);
  for (const scheme of ["http", "https", "ttp", "ttps", "HTTPS"]) {
    const url = `${scheme}://example.com/${"path/".repeat(200)}?a=1&b=2`;
    for (const body of [`${url}\n${smallArt}`, `${smallArt}\n${url}`, `${smallArt}\n参考 ${url}`]) {
      assert.deepEqual(calculateAsciiArtLayout(body, 300, getTextarAdvanceRatio), expected);
    }
  }
});

test("同じ行のURLを除いても前後のAAとURL以外の長い行は幅へ反映する", () => {
  const url = `https://example.com/${"a".repeat(2000)}`;
  assert.equal(measureLongestAsciiArtLine(`┌── ${url} ──┐`, getTextarAdvanceRatio), 6.625);
  assert.equal(
    measureLongestAsciiArtLine(`${url} ${url}\n${smallArt}`, getTextarAdvanceRatio),
    measureLongestAsciiArtLine(smallArt, getTextarAdvanceRatio),
  );
  assert.equal(measureLongestAsciiArtLine(`<${url}>${"─".repeat(40)}`, getTextarAdvanceRatio), 41);
  assert.equal(calculateAsciiArtLayout(`${smallArt}\n${"─".repeat(100)}`, 300, getTextarAdvanceRatio).fontSize, 6);
});

test("行末の空白・タブ・CRは縮小せず、行頭とAA内部の空白は保持する", () => {
  const padded = smallArt
    .split("\n")
    .map((line) => `${line}${" \t　\u00a0".repeat(100)}\r`)
    .join("\n");
  assert.deepEqual(
    calculateAsciiArtLayout(padded, 300, getTextarAdvanceRatio),
    calculateAsciiArtLayout(smallArt, 300, getTextarAdvanceRatio),
  );
  assert.equal(measureLongestAsciiArtLine("  ─  ─  ", getTextarAdvanceRatio), 3.25);
});

test("長いURLは文字送り幅の計算をせず、同じ文字の幅も本文内で再利用する", () => {
  const calls = [];
  const measure = (character) => {
    calls.push(character);
    return getTextarAdvanceRatio(character);
  };
  const body = `${smallArt}\nhttps://example.com/${"abcdef".repeat(10000)}`;
  assert.equal(measureLongestAsciiArtLine(body, measure), measureLongestAsciiArtLine(smallArt, getTextarAdvanceRatio));
  assert.ok(calls.length <= new Set(smallArt).size);
  assert.ok(!calls.includes("h"));
});

test("Textarの実際の文字送り幅をAAの横幅へ反映する", () => {
  assert.equal(getTextarAdvanceRatio("|"), 0.25);
  assert.equal(getTextarAdvanceRatio("_"), 0.3125);
  assert.equal(getTextarAdvanceRatio("（"), 0.5);
  assert.equal(getTextarAdvanceRatio("あ"), 0.9375);
  assert.equal(measureLongestAsciiArtLine("（あ|_", getTextarAdvanceRatio), 2);
});

test("タブとTextar未収録文字だけは端末フォント相当の幅へ戻す", () => {
  assert.equal(measureLongestAsciiArtLine("\t─", getTextarAdvanceRatio), 2.25);
  assert.equal(getTextarAdvanceRatio("漢"), undefined);
  assert.equal(measureLongestAsciiArtLine("漢漢", getTextarAdvanceRatio), 2);
  assert.equal(measureLongestAsciiArtLine("漢\u{1ab0}", getTextarAdvanceRatio), 1);
});

test("細いAA記号を全角扱いせず1pxだけ余白を残して画面幅へ収める", () => {
  assert.deepEqual(calculateAsciiArtLayout("（".repeat(10), 41, getTextarAdvanceRatio), {
    fontSize: 8,
    lineHeight: 9,
  });
  assert.deepEqual(calculateAsciiArtLayout("（".repeat(10), 84, getTextarAdvanceRatio), {
    fontSize: 16,
    lineHeight: 18,
  });
  assert.deepEqual(calculateAsciiArtLayout("─".repeat(100), 200, getTextarAdvanceRatio), {
    fontSize: 6,
    lineHeight: 7,
  });
});

test("設定文字サイズを上限にし、収まるAAは拡大も縮小もしない", () => {
  for (const preferredFontSize of [10, 15, 16, 24, 32]) {
    const layout = calculateAsciiArtLayout(smallArt, 500, getTextarAdvanceRatio, preferredFontSize);
    assert.equal(layout.fontSize, preferredFontSize);
    assert.equal(layout.lineHeight, Math.ceil(preferredFontSize * 1.125));
  }
  assert.equal(calculateAsciiArtLayout("─".repeat(20), 301, getTextarAdvanceRatio, 15).fontSize, 15);
  assert.equal(calculateAsciiArtLayout("─".repeat(20), 301, getTextarAdvanceRatio, 24).fontSize, 15);
});

test("横長AAも幅が広がったときに余白1pxまで使い、設定文字サイズを超えない", () => {
  const body = "─".repeat(30);
  for (const width of [200, 240.5, 300, 342, 450]) {
    const { fontSize } = calculateAsciiArtLayout(body, width, getTextarAdvanceRatio, 16);
    assert.ok(Math.abs(fontSize * 30 - (width - 1)) < 0.00001);
    assert.ok(fontSize <= 16);
  }
});

/** AndroidのTextAttributePropsとPixelUtilが使うfloat変換・px切り上げを再現する。 */
const androidFontPixels = (size, density) => Math.ceil(Math.fround(Math.fround(size) * Math.fround(density)));

test("Androidは実描画のpx切り上げで折り返さず、次の1pxでは収まらない最大文字サイズを使う", () => {
  const body = "─".repeat(30);
  for (const density of [1, 1.5, 2, 2.625, 2.75, 3, 3.5, 4]) {
    for (const width of [201.3, 240.5, 300, 342, 411.43]) {
      const { fontSize } = calculateAsciiArtLayout(body, width, getTextarAdvanceRatio, 16, density);
      const pixels = androidFontPixels(fontSize, density);
      const availablePixels = Math.floor(width * density) - 1;
      assert.ok(pixels * 30 <= availablePixels, `density=${density}, width=${width}, font=${fontSize}`);
      assert.ok((pixels + 1) * 30 > availablePixels);
      assert.ok(fontSize <= 16);
    }
  }
});

test("Androidでも設定サイズが収まるときは保ち、最小サイズ未満へは縮小しない", () => {
  assert.equal(calculateAsciiArtLayout(smallArt, 300, getTextarAdvanceRatio, 15, 2.625).fontSize, 15);
  assert.equal(calculateAsciiArtLayout("─".repeat(100), 200, getTextarAdvanceRatio, 15, 2.625).fontSize, 6);
});

test("AAを再表示・幅変更しても文字を再走査せず、表示寸法は元の計算と一致する", () => {
  let calls = 0;
  const cache = createAsciiArtLayoutCache((character) => {
    calls += 1;
    return getTextarAdvanceRatio(character);
  });
  const body = "┌──┐\n│ ＼／ │\n└──┘";
  for (const [width, fontSize, density] of [
    [300, 16, 0],
    [120, 24, 2.625],
    [300, 10, 3],
    [300, 15, 0],
  ]) {
    assert.deepEqual(
      cache.getLayout(body, width, fontSize, density),
      calculateAsciiArtLayout(body, width, getTextarAdvanceRatio, fontSize, density),
    );
  }
  const once = calls;
  cache.getLayout(body, 42);
  assert.equal(calls, once);
  cache.clear();
  cache.getLayout(body, 42);
  assert.equal(calls, once * 2);
});

test("AAキャッシュは保持文字数・LRU件数を守り、大きい単一本文を保持しない", () => {
  let calls = 0;
  const cache = createAsciiArtLayoutCache(
    () => {
      calls += 1;
      return 1;
    },
    6,
    2,
  );
  cache.getLayout("aa", 100);
  cache.getLayout("bbb", 100);
  cache.getLayout("aa", 100);
  cache.getLayout("cccc", 100);
  let before = calls;
  cache.getLayout("aa", 100);
  assert.equal(calls, before);
  cache.getLayout("bbb", 100);
  assert.ok(calls > before);
  cache.getLayout("1234567", 100);
  before = calls;
  cache.getLayout("1234567", 100);
  assert.ok(calls > before);
});
