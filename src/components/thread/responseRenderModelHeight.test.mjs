import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { createAsciiArtLayoutCache } from "../../functions/thread/asciiArtLayoutCore.ts";
import { createDisplayedResponseLookup } from "../../functions/thread/displayedResponseCache.ts";
import { getCollapsedResponseBody } from "../../functions/thread/longResponseCollapse.ts";
import {
  estimateInitialResponseBodyHeight,
  estimateResponseBodyHeight,
} from "../../functions/thread/responseHeightEstimate.ts";
import { getTextarAdvanceRatio } from "../../functions/thread/textarAdvance.ts";
import { getAsciiArtMeasurementText, getThreadBodyTopMargin } from "./responseBodyStyle.ts";
import { getResponseTreeIndent } from "./responseCellLayout.ts";
import { syncBodyTokenContext } from "./threadPresentationLazyCache.ts";

/**
 * 実装のキャッシュ・高さコールバックを、同じ本文と計測条件で実行する。
 * @param file コールバックを所有するソースファイル。
 * @param name 検証するコールバック。
 * @param context レイアウト関数と描画条件を共有する実行環境。
 */
function loadCallback(file, name, context) {
  const source = ts.createSourceFile(
    file,
    readFileSync(new URL(file, import.meta.url), "utf8"),
    ts.ScriptTarget.Latest,
    true,
  );
  let initializer;
  const visit = (node) => {
    if (ts.isVariableDeclaration(node) && node.name.getText(source) === name) initializer = node.initializer;
    ts.forEachChild(node, visit);
  };
  visit(source);
  assert.ok(initializer, name);
  const code = ts.transpileModule(`(${initializer.getText(source)})`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText;
  return vm.runInContext(code, context);
}

test("可視AAの配置準備は本文を解析せず実表示の縮小行高を使う", () => {
  const cache = createAsciiArtLayoutCache(getTextarAdvanceRatio);
  let preparations = 0;
  let formats = 0;
  let mediaExtractions = 0;
  const body = Array(36).fill("  │ ／＼ │  ").join("\n");
  const context = vm.createContext({
    useCallback: (fn) => fn,
    getResponseAsciiArtEnabled: (item) => item.aa !== false,
    getResponseDisplay: (item) => {
      formats += 1;
      return { asciiArtEnabled: item.aa !== false, body: item.body };
    },
    getCollapsedResponseBody,
    getBodyTokenCacheEntry: () => {
      preparations += 1;
      return { chunks: [[]] };
    },
    getMediaLinks: () => {
      mediaExtractions += 1;
      return [];
    },
    expandedLongResponses: new Set(),
    interactionSettings: {
      longResponseCollapseEnabled: false,
      responseBodyFontSize: 16,
      responseBodyLineHeight: 26,
      responseBodyTopMargin: 4,
      responseHorizontalPadding: 12,
    },
    whitespaceSettingsKey: "keep",
    targetLimit: 10,
    responseRenderModels: new Map(),
    syncBodyTokenContext,
    bodyTokenCacheRef: { current: { entries: new Map() } },
    knownBoardUrlSet: new Set(),
    knownBodyWacchois: new Set(),
    rememberThreadLazyCacheEntry: (entries, key, value) => {
      entries.set(key, value);
      return value;
    },
    estimateResponseBodyHeight,
    estimateInitialResponseBodyHeight,
    getAsciiArtLayout: cache.getLayout,
    getThreadBodyTopMargin,
    getAsciiArtMeasurementText,
    EMPTY_MEDIA_LINKS: [],
    ngMatchesByIndex: new Map(),
    revealedNgIndexes: new Set(),
    getResponseTreeIndent,
    viewportWidth: 35,
    getResponseContentWidth: (width) => width,
  });
  context.estimateResponseHeight = (item) =>
    50 + estimateInitialResponseBodyHeight(item.body, context.viewportWidth, 16, 26, 4);
  context.bodyTopMargin = loadCallback("./useThreadPresentation.tsx", "bodyTopMargin", context);
  const getModel = loadCallback("./useThreadPresentation.tsx", "getResponseRenderModel", context);
  context.getResponseRenderModel = getModel;
  const getPrepared = loadCallback("./useThreadResponseLayout.ts", "getPreparedItemHeight", context);
  const item = { hash: "aa", body, index: 1 };
  const narrowHeight = getPrepared(item);
  assert.equal(narrowHeight, 50 + 4 + 36 * cache.getLayout(body, 35).lineHeight);
  assert.equal(preparations, 0, "高さだけを求める間は描画用の解析を行わない");
  const narrow = getModel(item, 35);
  assert.equal(narrow.estimatedBodyHeight, 0, "AAは全文を1つの本文ブロックとして描画する");
  const previousFormats = formats;
  assert.equal(getModel(item, 35), narrow);
  assert.equal(formats, previousFormats, "再表示では本文整形を呼び直さない");
  assert.equal(preparations, 1);
  context.viewportWidth = 300;
  const wideHeight = getPrepared(item);
  assert.equal(wideHeight, 50 + 4 + 36 * 18);
  assert.ok(narrowHeight < wideHeight);
  context.interactionSettings.responseBodyFontSize = 24;
  const largerHeight = getPrepared(item);
  assert.equal(largerHeight, 50 + 4 + 36 * 27, "配置準備もAAの設定文字サイズを反映する");
  assert.ok(largerHeight > wideHeight);
  const before = preparations;
  const beforeFormats = formats;
  assert.equal(getPrepared({ hash: "ordinary", body: "通常の本文です。", index: 2, aa: false }), undefined);
  assert.equal(preparations, before, "通常文の準備で本文トークンを前倒ししない");
  assert.equal(formats, beforeFormats, "通常文は高さ調整のために整形しない");
  context.interactionSettings.longResponseCollapseEnabled = true;
  context.interactionSettings.longResponseThreshold = 20;
  assert.equal(getPrepared(item), undefined, "折りたたみ中はAA用の高さに置き換えない");
  context.expandedLongResponses.add(item.hash);
  assert.equal(getPrepared(item), largerHeight, "展開するとAA用の高さを使う");
  assert.equal(preparations, 1);
  assert.equal(mediaExtractions, 1, "メディアの抽出も描画モデルを作る時だけ行う");
  const expanded = getModel(item, 300);
  context.expandedLongResponses.clear();
  const folded = getModel(item, 300);
  assert.equal(folded.longResponseCollapsed, true);
  assert.notEqual(folded.displayBody, expanded.displayBody);
  context.interactionSettings.longResponseThreshold = 30;
  const longer = getModel(item, 300);
  assert.notEqual(longer.displayBody, folded.displayBody);
  context.whitespaceSettingsKey = "trim";
  assert.notEqual(getModel(item, 300), longer);
  assert.equal(getModel({ ...item, aa: false }, 300).asciiArtEnabled, false);
});

test("通常表示へ戻っても同じツリーを再利用し、検索の解除や元データ変更を区別する", () => {
  const rows = [
    { index: 1, hash: "a" },
    { index: 2, hash: "b" },
  ];
  let builds = 0;
  const context = vm.createContext({
    useMemo: (fn) => fn(),
    createResponseTree: (items) => {
      builds++;
      return items.map((item, i) => ({ ...item, treeParent: i ? 1 : null }));
    },
    searchTreeLookupRef: { current: null },
    normalDisplayedDatCacheRef: { current: null },
    ngFilteredDat: rows,
    ngContentDat: rows,
    responseAnchorTargetIndexes: new Map(),
    createDisplayedResponseLookup,
  });
  const display = (treeMode, filteredDat = rows) => {
    Object.assign(context, { treeMode, filteredDat });
    return loadCallback("./useThreadPresentation.tsx", "orderedDat", context);
  };
  assert.equal(display(true), rows);
  const filtered = [rows[1]];
  assert.equal(display(true, filtered), filtered);
  assert.equal(builds, 0);
  context.responseAnchorTargetIndexes.set(2, [1]);
  const tree = display(true);
  assert.equal(display(false), rows);
  assert.equal(display(true), tree);
  assert.equal(builds, 1);
  assert.equal(display(true, [rows[1]])[0].treeParent, null);
  assert.equal(display(true), tree);
  assert.equal(context.searchTreeLookupRef.current, null);
  const updated = [...rows, { index: 3, hash: "c" }];
  context.responseAnchorTargetIndexes.clear();
  context.ngFilteredDat = updated;
  assert.equal(display(false, updated), updated);
  assert.equal(context.normalDisplayedDatCacheRef.current, null);
  assert.equal(display(true, updated).length, 3);
  assert.equal(builds, 3);
});

test("検索結果は通常一覧と同じ位置の同一レスだけ高さキーを再利用する", () => {
  const layoutDat = [{ index: 1 }, { index: 2 }, { index: 4 }];
  const layoutKeys = ["a", "b", "d"];
  const recalculated = [];
  const context = vm.createContext({
    useMemo: (build) => build(),
    layoutDat,
    layoutKeys,
    displayedDat: [layoutDat[0], { index: 2 }, layoutDat[2]],
    treeMode: false,
    getResponseLayoutCacheKey: (item) => {
      recalculated.push(item.index);
      return String(item.index);
    },
  });
  const resolve = () => loadCallback("./useThreadResponseLayout.ts", "itemLayoutCacheKeys", context);
  assert.deepEqual(resolve(), ["a", "2", "4"]);
  assert.deepEqual(recalculated, [2, 4]);
  context.treeMode = true;
  assert.equal(resolve(), undefined);
  context.displayedDat = layoutDat;
  assert.strictEqual(resolve(), layoutKeys);
});
