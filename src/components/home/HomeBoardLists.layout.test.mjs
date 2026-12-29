/** 板一覧のキーと、スレッド行の余白・初期推定高の整合を検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import {
  createBoardListItems,
  filterBoardListItems,
  getBoardCategoryLinks,
  hasMultipleBoardCategories,
} from "../../functions/board/boardListItems.ts";
import * as layoutModule from "../../functions/board/boardVirtualizedList.ts";

const { homeStyles: styles } = loadTypeScriptModule(new URL("./HomeBoardLists.tsx", import.meta.url), {
  react: { memo: (component) => component },
  "react/jsx-runtime": {},
  "react-native": { StyleSheet: { create: (styles) => styles, hairlineWidth: 0.5 } },
  "@/components/common/SearchHighlightedText": {},
  "@/components/common/useWindowDimensions": {},
  "@/components/home/BoardVirtualizedList": {},
  "@/components/theme/AppThemeProvider": {},
  "@/constants/contrastColors": { LIGHT_MODE_CONTRAST_COLORS: {} },
  "@/constants/feedbackColors": { FEEDBACK_COLORS: { dark: {} } },
  "@/functions/board/boardVirtualizedList": layoutModule,
  "@/functions/board/favoriteBoards": { getFavoriteBoardKey: (url) => url.replace(/\/+$/, "") },
  "@/functions/board/prepareNativeThreadHeights": {},
  "@/functions/settings/interactionSettings": {},
  "@/functions/settings/themeSettings": { VISITED_SURFACE_COLORS: {} },
  "@/functions/thread/threadFavorites": {},
  "@/functions/thread/threadListHistory": {},
  "@/functions/thread/threadMomentum": {},
});

test("同名カテゴリや同じURLがあっても絞り込み前後でキーを維持する", () => {
  const url = "https://example.test/board";
  const items = createBoardListItems([
    { name: "カテゴリ", boards: [] },
    {
      name: "カテゴリ",
      boards: [
        { name: "先頭", url },
        { name: "一致", url: `${url}/` },
      ],
    },
    { name: "除外", boards: [{ name: "対象外", url }] },
  ]);
  const filtered = filterBoardListItems(items, (name) => name === "一致");
  assert.deepEqual(
    Array.from(filtered, (item) => item.key),
    ["category:カテゴリ:1", "board:カテゴリ:1:https://example.test/board:1"],
  );
  assert.equal(filtered[1], items[2]);
  assert.equal(filtered[1].boardKey, url);
  assert.equal(
    filterBoardListItems(items, () => true),
    items,
  );
  assert.equal(filterBoardListItems(items, () => false).length, 0);
});

test("新着なしの補足文字もバッジ文字も行高と上下余白を文字の計測から分ける", () => {
  for (const name of ["metric", "detail", "backgroundDatTargetBadgeText", "newResponseBadgeText"]) {
    assert.equal(styles[name].lineHeight, 18, name);
    assert.equal(styles[name].includeFontPadding, false, name);
    assert.equal(styles[name].paddingVertical ?? 0, 0, name);
  }
  assert.equal(styles.metaText.marginVertical, 3);
  for (const name of ["backgroundDatTargetBadge", "newResponseBadge"]) {
    assert.equal(styles[name].paddingVertical, 3, name);
    assert.equal(styles[name].lineHeight, undefined, name);
  }
});

test("新着・自動取得バッジの有無にかかわらず推定高は行の文字と余白に一致する", () => {
  for (const verticalSpacing of [
    styles.metaText.marginVertical,
    styles.backgroundDatTargetBadge.paddingVertical,
    styles.newResponseBadge.paddingVertical,
  ]) {
    for (const lines of [1, 2, 3]) {
      const actualHeight =
        styles.rowContent.paddingVertical * 2 +
        styles.rowContent.gap +
        styles.rowLabel.lineHeight * lines +
        styles.metric.lineHeight +
        verticalSpacing * 2 +
        styles.row.borderBottomWidth;
      const title = "あ".repeat(lines === 1 ? 5 : (lines - 1) * 20 + 1);
      assert.equal(layoutModule.estimateThreadListRowHeight(title, 346, 0.5), actualHeight);
    }
  }
});

test("Androidのマーカーと区切り線を重ねても折り返し幅と行の外寸を保つ", () => {
  assert.equal(styles.androidThreadRow.borderLeftWidth, 0);
  assert.equal(styles.androidThreadRow.borderBottomWidth, 0);
  assert.equal(styles.androidThreadRow.paddingLeft, styles.row.paddingLeft + styles.row.borderLeftWidth);
  assert.equal(styles.androidThreadRow.paddingBottom, styles.row.borderBottomWidth);
  assert.equal(styles.androidThreadMarker.width, styles.row.borderLeftWidth);
  assert.equal(styles.androidRowSeparator.height, styles.row.borderBottomWidth);
});

test("Androidの小数密度でタイトルと補足の行高を物理pxに切り上げ、行の外寸を丸める", () => {
  const density = 2.625;
  const separator = 1 / density;
  for (const [lines, pixels] of [
    [1, 162],
    [2, 215],
    [3, 268],
    [4, 321],
  ]) {
    const title = "あ".repeat((lines - 1) * 20 + 1);
    assert.equal(layoutModule.estimateThreadListRowHeight(title, 346, separator, density), pixels / density);
    assert.equal(layoutModule.estimateThreadListRowHeight(title, 346, 0.5, 2), 41.5 + lines * 20);
  }
});

test("カテゴリ移動は直接登録や単一カテゴリで非表示、同名見出しや検索後は表示分だけを数える", () => {
  const a = { name: "板A", url: "https://example.test/a/" };
  const b = { name: "板B", url: "https://example.test/b/" };
  for (const single of [
    { name: "直接登録", boards: [a] },
    { name: "単一", boards: [a, b] },
  ]) {
    assert.equal(hasMultipleBoardCategories(createBoardListItems([single])), false);
    assert.deepEqual(getBoardCategoryLinks(createBoardListItems([single])), []);
  }
  const items = createBoardListItems([
    { name: "同名", boards: [a, b] },
    { name: "同名", boards: [b] },
  ]);
  assert.equal(hasMultipleBoardCategories(items), true);
  const links = getBoardCategoryLinks(items);
  assert.deepEqual(
    links.map(({ index, count }) => [index, count]),
    [
      [0, 2],
      [3, 1],
    ],
  );
  assert.notEqual(links[0].key, links[1].key);
  const filtered = filterBoardListItems(items, (name) => name === b.name);
  assert.deepEqual(
    getBoardCategoryLinks(filtered).map(({ key, index, count }) => [key, index, count]),
    [
      [links[0].key, 0, 1],
      [links[1].key, 2, 1],
    ],
  );
  assert.deepEqual(getBoardCategoryLinks(filterBoardListItems(items, (name) => name === a.name)), []);
  assert.equal(styles.category.lineHeight + 2 * styles.category.paddingVertical, 34);
});
