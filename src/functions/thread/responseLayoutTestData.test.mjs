import assert from "node:assert/strict";
import test from "node:test";
import { getBoardUrlKey } from "../board/boardDisplay.ts";
import { splitDatNameIdentities } from "../dat/nameFieldIdentity.ts";
import { createResponseAliasMap, getResponseAliasName, validateResponseAliasDraft } from "./responseAliasStorage.ts";
import {
  createHeavyScrollTestOptions,
  createOrdinaryScrollTestOptions,
  createResponseLayoutTestAliases,
  createResponseLayoutTestContent,
  createResponseLayoutTestNgRules,
  DEFAULT_RESPONSE_LAYOUT_TEST_OPTIONS,
  getResponseLayoutTestCount,
  RESPONSE_LAYOUT_TEST_BODIES,
  RESPONSE_LAYOUT_TEST_HEADERS,
} from "./responseLayoutTestData.ts";
import { RESPONSE_LAYOUT_TEST_LARGE_MEDIA_ASSETS } from "./responseLayoutTestLargeMediaAssets.ts";
import { RESPONSE_LAYOUT_TEST_MEDIA_ASSETS } from "./responseLayoutTestMediaAssets.ts";
import { getResponseLayoutTestMedia, registerResponseLayoutTestMedia } from "./responseLayoutTestMediaRegistry.ts";
import { getResponseLayoutTestMediaAssets } from "./responseLayoutTestMediaVariants.ts";

const options = (overrides = {}) => ({ ...DEFAULT_RESPONSE_LAYOUT_TEST_OPTIONS, ...overrides });
const rows = (content) =>
  content.datText
    .trimEnd()
    .split("\n")
    .map((row) => row.split("<>"));

test("重い画像素材のPNG実寸は4K横長・4K縦長・3K正方形で、小さな仮画像ではない", () => {
  assert.deepEqual(
    RESPONSE_LAYOUT_TEST_LARGE_MEDIA_ASSETS.map((asset) => {
      const bytes = Buffer.from(asset.base64, "base64");
      assert.equal(bytes.length, asset.byteLength);
      assert.equal(bytes.subarray(1, 4).toString(), "PNG");
      return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
    }),
    [
      [4096, 1365],
      [1365, 4096],
      [3072, 3072],
    ],
  );
});

test("重い4000レスは異なる画像取得元・AA・段階長文を含み、通常条件の件数を保つ", () => {
  const config = createHeavyScrollTestOptions(options());
  const content = createResponseLayoutTestContent(config, "heavy-4000");
  const generated = rows(content);
  assert.equal(config.layoutTrace, false);
  assert.equal(generated.length, 4000);
  assert.equal(content.entry.responseCount, 4000);
  const assets = getResponseLayoutTestMediaAssets(true);
  const names = new Set(assets.map((asset) => asset.name));
  assert.equal(names.size, assets.length);
  const urls = content.datText.match(/https:\/\/response-layout-test\.invalid\/media\/[^<]+/gu);
  assert.equal(new Set(urls).size, 194);
  assert.ok(urls.every((url) => names.has(url.split("/").at(-1))));
  assert.match(generated[2][3], /┌────┐/u);
  assert.equal((generated[3][3].match(/└─┴──┘/gu) ?? []).length, 6);
  assert.match(generated[4][3], /80行目/u);
  assert.equal(getResponseLayoutTestCount(options()), 182);
  assert.equal(getResponseLayoutTestCount(options({ body: "scroll-stress", includeMedia: false })), 0);
});

test("通常文章4000レスは全件異なる本文を作り、既定の全パターン件数を変更しない", () => {
  const config = createOrdinaryScrollTestOptions(options({ includeMedia: true, ng: "hide", alias: "long" }));
  assert.equal(config.header, "normal");
  assert.equal(config.body, "ordinary");
  assert.equal(config.includeMedia, false);
  assert.equal(config.ng, "none");
  assert.equal(config.alias, "none");
  const content = createResponseLayoutTestContent(config, "scroll-4000");
  const generated = rows(content);
  assert.equal(getResponseLayoutTestCount(config), 4000);
  assert.equal(content.entry.responseCount, 4000);
  assert.equal(generated.length, 4000);
  assert.equal(new Set(generated.map((fields) => fields[3])).size, 4000);
  assert.ok(generated.every((fields) => fields[3].length >= 80 && fields[3].length < 1000));
  assert.doesNotMatch(content.datText, /https?:\/\//u);
  assert.equal(getResponseLayoutTestCount(options()), 182);
  assert.equal(getResponseLayoutTestCount(options({ repetitions: 100 })), 2000);
});

test("全組み合わせを重複なく生成し、既定では外部素材を含めない", () => {
  const headers = RESPONSE_LAYOUT_TEST_HEADERS.filter((p) => !["mixed", "custom"].includes(p.id));
  const bodies = RESPONSE_LAYOUT_TEST_BODIES.filter(
    (p) => !["mixed", "custom", "ordinary", "conversation"].includes(p.id) && !p.media,
  );
  const content = createResponseLayoutTestContent(options(), "first");
  const generated = rows(content);
  assert.equal(generated.length, headers.length * bodies.length);
  assert.equal(new Set(generated.map((fields) => fields.slice(0, 4).join("<>"))).size, generated.length);
  assert.ok(generated.every((fields) => fields.length === 5));
  assert.doesNotMatch(content.datText, /https?:\/\/(?!example\.com\/)/u);
  assert.equal(content.entry.byteLength, Buffer.byteLength(content.datText));
  assert.equal(getResponseLayoutTestCount(options()), generated.length);
  assert.equal(createResponseLayoutTestContent(options(), "second").datText, content.datText);
  assert.notEqual(createResponseLayoutTestContent(options(), "second").entry.id, content.entry.id);
});

test("どんぐり・第2ID・ワッチョイは本物の名前欄パーサーで分離できる", () => {
  const first = (header) =>
    splitDatNameIdentities(rows(createResponseLayoutTestContent(options({ header, body: "short" }), header))[0][0]);
  assert.equal(first("donguri").donguri, "警備員[Lv.0][新芽]");
  assert.equal(first("hunter").donguri, "ハンター[Lv.999][木]");
  assert.equal(first("outage").donguri, "ころころ");
  assert.equal(first("secondary-id").secondaryId, "abc0001");
  assert.equal(first("all-fields").wacchoi, "ﾜｯﾁｮｲ-p abcdefgh-01234567");
  assert.ok(first("all-fields").donguri);
});

test("同じどんぐりとAAを100レス連続させ、空本文も空のまま検証する", () => {
  const content = createResponseLayoutTestContent(options({ header: "donguri", body: "aa", repetitions: 100 }), "aa");
  assert.equal(rows(content).length, 100);
  assert.ok(rows(content).every((fields) => fields[3].includes("┌────┐")));
  assert.equal(rows(createResponseLayoutTestContent(options({ header: "empty", body: "empty" }), "empty"))[0][3], "");
  assert.equal(getResponseLayoutTestCount(options({ repetitions: 100 })), 2000);
  assert.equal(getResponseLayoutTestCount(options({ repetitions: Number.NaN })), getResponseLayoutTestCount(options()));
});

test("自由入力のDAT区切り・HTML・改行で別レスや別ヘッダーを挿入しない", () => {
  const content = createResponseLayoutTestContent(
    options({
      header: "custom",
      body: "custom",
      customHeader: { ...DEFAULT_RESPONSE_LAYOUT_TEST_OPTIONS.customHeader, name: "名前<>偽\n次行", id: "ID<>別欄" },
      customBody: "本文<>偽\n<script>test</script>&amp;",
    }),
    "custom",
  );
  assert.equal(rows(content).length, 1);
  assert.equal(rows(content)[0].length, 5);
  assert.match(content.datText, /名前&lt;&gt;偽 次行/u);
  assert.match(content.datText, /本文&lt;&gt;偽<br>&lt;script&gt;test&lt;\/script&gt;&amp;amp;/u);
});

test("名付けは既存ルールエンジンを通し、ワッチョイ・ID・第2IDの優先順位を守る", () => {
  const aliases = createResponseLayoutTestAliases(options({ alias: "short" }));
  for (const alias of aliases) {
    assert.equal(validateResponseAliasDraft(alias), null);
    assert.equal(alias.boardUrl, getBoardUrlKey(alias.boardUrl));
  }
  const map = createResponseAliasMap(aliases);
  assert.equal(getResponseAliasName(map, { wacchoi: "demo", id: "DEMO", secondaryId: "abc0001" }), "名付けﾜｯﾁｮｲ");
  assert.equal(getResponseAliasName(map, { wacchoi: "", id: "DEMO", secondaryId: "abc0001" }), "名付けID");
  assert.equal(getResponseAliasName(map, { wacchoi: "", id: "", secondaryId: "abc0001" }), "名付け第2ID");
  assert.equal(getResponseAliasName(map, { wacchoi: "", id: "", secondaryId: "" }), null);
  assert.deepEqual(createResponseLayoutTestAliases(options()), []);
  const custom = createResponseLayoutTestAliases(
    options({ alias: "custom", aliasKind: "id", customAlias: "長".repeat(60) }),
  );
  assert.equal(custom.length, 1);
  assert.equal(custom[0].name.length, 40);
});

test("NG有効時だけ5レスごとの対象と返信を作り、タップ解除・連鎖の条件を渡す", () => {
  const config = options({ header: "donguri", body: "aa", repetitions: 20, ng: "tap-to-reveal", ngChain: true });
  const generated = rows(createResponseLayoutTestContent(config, "ng"));
  assert.deepEqual(
    generated.flatMap((row, i) => (row[2].includes("ID:LAYOUTNG") ? [i + 1] : [])),
    [1, 6, 11, 16],
  );
  assert.match(generated[1][3], /^&gt;&gt;1<br>/u);
  assert.match(generated[6][3], /^&gt;&gt;6<br>/u);
  const [rule] = createResponseLayoutTestNgRules(config);
  assert.equal(rule.displayMode, "tap-to-reveal");
  assert.equal(rule.chain, true);
  assert.equal(rule.scope, "board");
  assert.equal(createResponseLayoutTestNgRules(options({ ng: "hide" }))[0].displayMode, "hide");
  assert.deepEqual(createResponseLayoutTestNgRules(options()), []);
});

test("メディアは自作データだけを登録し、検証終了後や通常URLは置換しない", () => {
  for (const asset of RESPONSE_LAYOUT_TEST_MEDIA_ASSETS) {
    const bytes = Buffer.from(asset.base64, "base64");
    assert.equal(bytes.length, asset.byteLength);
    if (asset.mime === "image/png") assert.equal(bytes.subarray(1, 4).toString(), "PNG");
    if (asset.mime === "image/gif") assert.equal(bytes.subarray(0, 3).toString(), "GIF");
    if (asset.mime === "video/mp4") assert.equal(bytes.subarray(4, 8).toString(), "ftyp");
  }
  const content = createResponseLayoutTestContent(options({ includeMedia: true }), "media");
  assert.doesNotMatch(content.datText, /https?:\/\/(?!example\.com\/|response-layout-test\.invalid\/)/u);
  const url = "https://response-layout-test.invalid/media/wide.png";
  const clear = registerResponseLayoutTestMedia([[url, { uri: "file:///test/wide.png", byteLength: 100 }]]);
  assert.equal(getResponseLayoutTestMedia(url).uri, "file:///test/wide.png");
  assert.equal(getResponseLayoutTestMedia("https://example.com/image.png"), undefined);
  clear();
  assert.equal(getResponseLayoutTestMedia(url), undefined);
});

test("更新検証は本文の既存行を保ったまま安価付きレスだけを追記する", async () => {
  const { createHeaderWrapRefreshDat } = await import("./responseLayoutTestData.ts");
  const initial = createResponseLayoutTestContent(options({ refreshHeaderWrap: true }), "refresh");
  assert.equal(initial.entry.responseCount, 24);
  assert.equal(rows(initial).length, 24);
  const next = createHeaderWrapRefreshDat(1);
  assert.ok(next.startsWith(initial.datText));
  assert.equal(next.trimEnd().split("\n").length, 25);
  assert.ok(next.includes("&gt;&gt;24"));
  assert.ok(createHeaderWrapRefreshDat(2).startsWith(next));
  assert.equal(createHeaderWrapRefreshDat(20), createHeaderWrapRefreshDat(21));
});
