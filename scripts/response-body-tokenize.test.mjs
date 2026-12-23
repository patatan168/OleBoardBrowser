/** 本文の軽量経路でも操作対象と文字列を失わないことを検証する。 */

import assert from "node:assert/strict";
import test from "node:test";
import { LIGHT_MODE_CONTRAST_COLORS } from "../src/constants/contrastColors.ts";
import * as bbsThreadLocation from "../src/functions/board/bbsThreadLocation.ts";
import * as eddist from "../src/functions/board/eddist.ts";
import * as machi from "../src/functions/board/machi.ts";
import * as mediaUrl from "../src/functions/media/mediaUrl.ts";
import {
  extractResponseAnchorTargets,
  RESPONSE_ANCHOR_BLOCK_PATTERN_SOURCE,
  shouldIgnoreResponseAnchors,
} from "../src/functions/thread/responseAnchor.ts";
import { splitResponseTextByKnownWacchois } from "../src/functions/thread/responseBodyIdentity.ts";
import * as httpUrl from "../src/functions/url/httpUrl.ts";
import { loadTypeScriptModule } from "./helpers/loadTypeScriptModule.mjs";

const responseUrl = loadTypeScriptModule(
  new URL("../src/functions/thread/responseUrl.ts", import.meta.url),
  {
    "@/functions/board/bbsThreadLocation": bbsThreadLocation,
    "@/functions/board/eddist": eddist,
    "@/functions/board/machi": machi,
    "@/functions/media/mediaUrl": mediaUrl,
    "@/functions/url/httpUrl": httpUrl,
  },
  { URL },
);
const anchorParseInputs = [];
const themeConstants = { LINK_COLORS: { dark: "#60a5fa", light: "#2563eb" } };
const responseLinkColors = loadTypeScriptModule(
  new URL("../src/components/thread/responseLinkColors.ts", import.meta.url),
  {
    "@/constants/contrastColors": { LIGHT_MODE_CONTRAST_COLORS },
    "@/constants/theme": themeConstants,
  },
);
const { ResponseBody } = loadTypeScriptModule(new URL("../src/components/thread/RenderBody.tsx", import.meta.url), {
  react: { use: () => null },
  "./BoardWordMarkerContext": { BoardWordMarkerContext: {} },
  "react/jsx-runtime": {
    jsx: (type, props) => ({ type, props }),
    jsxs: (type, props) => ({ type, props }),
  },
  "react-native": { StyleSheet: { create: (styles) => styles }, Text: "Text" },
  "@/components/common/SearchHighlightedText": { renderSearchHighlightedText: ({ text }) => text },
  "@/components/theme/AppThemeProvider": { useAppTheme: () => ({}) },
  "@/constants/theme": themeConstants,
  "./Anchor": { Anchor: "Anchor" },
  "./ConfiguredLongPressText": { ConfiguredLongPressText: "ConfiguredLongPressText" },
  "./responseLinkColors": responseLinkColors,
});
const { tokenizeResponseBody } = loadTypeScriptModule(
  new URL("../src/functions/thread/responseBodyTokens.ts", import.meta.url),
  {
    "./responseAnchor": {
      shouldIgnoreResponseAnchors,
      extractResponseAnchorTargets: (value, limit) => {
        anchorParseInputs.push(value);
        return extractResponseAnchorTargets(value, limit);
      },
      RESPONSE_ANCHOR_BLOCK_PATTERN_SOURCE,
    },
    "./responseBodyIdentity": { splitResponseTextByKnownWacchois },
    "./responseUrl": responseUrl,
    "../url/httpUrl": httpUrl,
  },
);
const normalize = (value) => JSON.parse(JSON.stringify(value));

test("日本語・絵文字を本文へ残し、省略したYouTubeと画像を正しい移動先にする", () => {
  const body = "画像https://example.com/a.jpg説明😀youtu.be/dQw4w9WgXcQ動画👩🏽‍💻i.imgur.com/abcde.png画像 >>12 ID:ABC";
  const tokens = tokenizeResponseBody(body, new Set(), new Set());
  assert.equal(tokens.map((t) => (t.type === "url" ? t.link.url : t.text)).join(""), body);
  const links = tokens.filter((t) => t.type === "url").map((t) => t.link);
  assert.deepEqual(normalize(links.map((l) => [l.url, l.targetUrl, l.kind])), [
    ["https://example.com/a.jpg", "https://example.com/a.jpg", "media"],
    ["youtu.be/dQw4w9WgXcQ", "https://youtu.be/dQw4w9WgXcQ", "youtube"],
    ["i.imgur.com/abcde.png", "https://i.imgur.com/abcde.png", "media"],
  ]);
  assert.deepEqual(normalize(tokens.filter((t) => t.type === "anchor").flatMap((t) => t.targets)), [12]);
});

test("括弧を通常文として残し、直後のURL・安価・IDをそれぞれ操作対象にする", () => {
  for (const [open, close] of [
    ["(", ")"],
    ["（", "）"],
    ["「", "」"],
    ["【", "】"],
  ]) {
    const body = `${open}https://example.com/a_(b)${close}説明${open}ttps://example.com/b${close}>>12 ID:ABC`;
    const tokens = normalize(tokenizeResponseBody(body, new Set(), new Set()));
    const urls = tokens.filter((token) => token.type === "url");
    assert.deepEqual(
      urls.map((token) => token.link.url),
      ["https://example.com/a_(b)", "ttps://example.com/b"],
    );
    assert.deepEqual(
      urls.map((token) => token.link.targetUrl),
      ["https://example.com/a_(b)", "https://example.com/b"],
    );
    assert.ok(urls.every((token) => token.link.suffix === ""));
    assert.equal(tokens.map((token) => (token.type === "url" ? token.link.url : token.text)).join(""), body);
    assert.deepEqual(
      tokens.filter((token) => token.type !== "text").map((token) => token.type),
      ["url", "url", "anchor", "identity"],
    );
    assert.ok(tokens.some((token) => token.type === "text" && token.text.includes(close)));
  }
});

test("本文のURL・既知ID・ワッチョイに下線を付け、識別子のタップ先を保つ", () => {
  const wacchoi = "ﾜｯﾁｮｲ ab12-cd34";
  const pressed = [];
  const elements = ResponseBody({
    tokens: tokenizeResponseBody(
      `https://example.test/a ID:ABC ${wacchoi} 通常文`,
      new Set(["ABC"]),
      new Set([wacchoi]),
    ),
    searchQuery: "",
    onIdentityPress: (...args) => pressed.push(args),
  });
  const links = elements.filter((element) => element.props?.accessibilityRole === "link");
  assert.equal(links.length, 3);
  for (const link of links) {
    const style = Object.assign({}, ...link.props.style);
    assert.equal(style.textDecorationLine, "underline");
    assert.ok(style.color);
  }
  for (const link of links.slice(1)) link.props.onPress({ stopPropagation() {} });
  assert.deepEqual(pressed, [
    ["id", "ABC"],
    ["wacchoi", wacchoi],
  ]);
  assert.equal(elements.at(-1), " 通常文");
});

test("描画するリンク要素とタップ・長押しの対象に括弧を含めない", () => {
  const url = "https://example.com/a_(b)";
  const body = `（${url}）`;
  const pressed = [];
  const copied = [];
  const elements = ResponseBody({
    tokens: tokenizeResponseBody(body, new Set(), new Set()),
    onUrlPress: (value) => pressed.push(value),
    onUrlLongPress: (value) => copied.push(value),
    searchQuery: "",
  });
  const links = elements.filter((element) => element.type === "ConfiguredLongPressText");
  assert.equal(links.length, 1);
  assert.equal(links[0].props.children[0], url);
  assert.equal(links[0].props.children[1], null);
  links[0].props.onPress({ stopPropagation() {} });
  links[0].props.onLongPress({ stopPropagation() {} });
  assert.deepEqual(pressed, [url]);
  assert.deepEqual(copied, [url]);
  assert.equal(elements.filter((element) => typeof element === "string").join(""), "（）");
});

test("通常の短文は一つの最終Textトークンとして返す", () => {
  assert.deepEqual(normalize(tokenizeResponseBody("通常の短文", new Set(), new Set())), [
    { type: "text", text: "通常の短文" },
  ]);
});

test("軽量経路でも既知ワッチョイを操作可能なトークンへ分ける", () => {
  const value = "ﾜｯﾁｮｲ ab12-cd34";
  assert.deepEqual(normalize(tokenizeResponseBody(`前${value}後`, new Set(), new Set([value]))), [
    { type: "text", text: "前" },
    { type: "identity", identityKind: "wacchoi", text: value, value },
    { type: "text", text: "後" },
  ]);
});

test("句読点の少ない本文でも省略URL・ドットのないHTTPホスト・小文字IDを検出する", () => {
  for (const [body, type, value] of [
    ["移動//youtu.be 説明", "url", "//youtu.be"],
    ["接続HTTP://localhost 説明", "url", "HTTP://localhost"],
    ["確認 id:abc", "identity", "id:abc"],
    ["確認>>12", "anchor", ">>12"],
  ]) {
    const tokens = tokenizeResponseBody(body, new Set(), new Set());
    const token = tokens.find((item) => item.type === type);
    assert.equal(token?.type === "url" ? token.link.url : token?.text, value);
  }
  assert.deepEqual(normalize(tokenizeResponseBody("", new Set(), new Set())), []);
});

test("安価・URL・IDを含む本文は従来どおり操作可能なトークンを保つ", () => {
  const tokens = tokenizeResponseBody(">>12 https://example.com ID:ABC", new Set(), new Set());
  assert.deepEqual(
    [...tokens].filter((token) => token.type !== "text").map((token) => token.type),
    ["anchor", "url", "identity"],
  );
});

test("別の本文の解析が途中に入っても元の安価とIDを同じ順で一度ずつ返す", () => {
  let nested = false;
  class InterleavedWacchois extends Set {
    get size() {
      if (!nested) {
        nested = true;
        assert.equal(tokenizeResponseBody("別文 >>9", new Set(), new Set()).at(-1)?.text, ">>9");
      }
      return super.size;
    }
  }
  const tokens = tokenizeResponseBody("先頭 >>12 中間 ID:ABC 末尾", new Set(), new InterleavedWacchois());
  assert.equal(nested, true);
  assert.deepEqual(
    Array.from(tokens, (token) => token.text),
    ["先頭 ", ">>12", " 中間 ", "ID:ABC", " 末尾"],
  );
});

test("リンクを含む長文でもアンカー解析はアンカー文字列だけに行う", () => {
  anchorParseInputs.length = 0;
  const body = `${"普通の文章".repeat(200)} >>12 https://example.com/ ID:ABC 末尾`;
  const tokens = tokenizeResponseBody(body, new Set(), new Set());
  assert.equal(tokens.map((token) => (token.type === "url" ? token.link.url : token.text)).join(""), body);
  assert.deepEqual(anchorParseInputs, [">>12"]);
});

test("範囲・複数行の安価、h省略URL、ID、未知ID、Unicodeの文字列を保つ", () => {
  const body = "😀 >>3-1、5\n>>8 ttps://example.com/a ID:ABC ID:??? >>0 末尾";
  const tokens = normalize(tokenizeResponseBody(body, new Set(), new Set()));
  assert.equal(tokens.map((token) => (token.type === "url" ? token.link.url : token.text)).join(""), body);
  assert.deepEqual(
    tokens.filter((token) => token.type === "anchor"),
    [{ type: "anchor", text: ">>3-1、5\n>>8", targets: [3, 2, 1, 5, 8] }],
  );
  assert.deepEqual(
    tokens.filter((token) => token.type === "identity"),
    [{ type: "identity", identityKind: "id", text: "ID:ABC", value: "ABC" }],
  );
  assert.equal(tokens.find((token) => token.type === "url").link.url, "ttps://example.com/a");
});

test("上限を超える安価をすべて通常文に戻し、URLや分割後の本文を保つ", () => {
  const body = ">>1-4000 >>5\n確認 https://example.com/ >>20";
  const tokens = tokenizeResponseBody(body, new Set(), new Set(), 10);
  assert.ok(!tokens.some((token) => token.type === "anchor"));
  assert.ok(tokens.some((token) => token.type === "url"));
  assert.equal(tokens.map((t) => (t.type === "url" ? t.link.url : t.text)).join(""), body);
  const separated = ">>1,2,3\n続き >>4,5,6";
  assert.equal(shouldIgnoreResponseAnchors(separated, 5), true);
  for (const chunk of separated.split("\n")) {
    assert.ok(
      !tokenizeResponseBody(chunk, new Set(), new Set(), 5, shouldIgnoreResponseAnchors(separated, 5)).some(
        (t) => t.type === "anchor",
      ),
    );
  }
  assert.equal(tokenizeResponseBody(separated, new Set(), new Set(), 0).filter((t) => t.type === "anchor").length, 2);
});
