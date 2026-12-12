/** 板一覧のキーと、スレッド行の余白・初期推定高の整合を検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import { createBoardListItems, filterBoardListItems } from "../../functions/board/boardListItems.ts";
import * as layoutModule from "../../functions/board/boardVirtualizedList.ts";

const { homeStyles: styles } = loadTypeScriptModule(new URL("./HomeBoardLists.tsx", import.meta.url), {
  react: { memo: (component) => component },
  "react/jsx-runtime": {},
  "react-native": { StyleSheet: { create: (styles) => styles, hairlineWidth: 0.5 } },
  "@/components/common/SearchHighlightedText": {},
  "@/components/home/BoardVirtualizedList": {},
  "@/components/theme/AppThemeProvider": {},
  "@/constants/contrastColors": { LIGHT_MODE_CONTRAST_COLORS: {} },
  "@/constants/feedbackColors": { FEEDBACK_COLORS: { dark: {} } },
  "@/functions/board/boardVirtualizedList": layoutModule,
  "@/functions/board/favoriteBoards": { getFavoriteBoardKey: (url) => url.replace(/\/+$/, "") },
  "@/functions/board/prepareNativeThreadHeights": {},
  "@/functions/settings/interactionSettings": {},
  "@/functions/settings/themeSettings": { VISITED_SURFACE_COLORS: {} },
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
  assert.equal(
    filterBoardListItems(items, () => true),
    items,
  );
  assert.equal(filterBoardListItems(items, () => false).length, 0);
});

test("新着なしの補足文字もバッジ文字も行高と上下余白を別ノードで管理する", () => {
  for (const name of ["metric", "detail", "backgroundDatTargetBadgeText", "newResponseBadgeText"]) {
    assert.equal(styles[name].lineHeight, 18, name);
    assert.equal(styles[name].includeFontPadding, false, name);
    assert.equal(styles[name].paddingVertical ?? 0, 0, name);
  }
  for (const name of ["metaTextContainer", "backgroundDatTargetBadge", "newResponseBadge"]) {
    assert.equal(styles[name].paddingVertical, 3, name);
    assert.equal(styles[name].lineHeight, undefined, name);
  }
});

test("新着・自動取得バッジの有無にかかわらず推定高は行の文字と余白に一致する", () => {
  for (const name of ["metaTextContainer", "backgroundDatTargetBadge", "newResponseBadge"]) {
    for (const lines of [1, 2, 3]) {
      const actualHeight =
        styles.rowContent.paddingVertical * 2 +
        styles.rowContent.gap +
        styles.rowLabel.lineHeight * lines +
        styles.metric.lineHeight +
        styles[name].paddingVertical * 2 +
        styles.row.borderBottomWidth;
      const title = "あ".repeat(lines === 1 ? 5 : (lines - 1) * 20 + 1);
      assert.equal(layoutModule.estimateThreadListRowHeight(title, 346, 0.5), actualHeight);
    }
  }
});
