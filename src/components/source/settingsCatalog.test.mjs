/** 設定検索の語句と遷移先の整合性を検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { SETTINGS_SECTIONS, searchSettings } from "./settingsCatalog.ts";

test("空白だけの検索では結果を表示しない", () => {
  assert.deepEqual(searchSettings("  "), []);
});
test("英語の別名を大文字小文字と前後空白を無視して検索する", () => {
  const results = searchSettings("  WALLPAPER  ");
  assert.equal(results.length, 1);
  assert.equal(results[0].section, "theme");
});
test("お気に入りの順番を検索すると編集先へ到達できる", () => {
  assert.ok(searchSettings("順番").some((item) => item.section === "favorites"));
});
test("検索結果のカテゴリはすべて遷移可能で、カテゴリIDは重複しない", () => {
  const ids = new Set(SETTINGS_SECTIONS.map((section) => section.id));
  assert.equal(ids.size, SETTINGS_SECTIONS.length);
  for (const section of SETTINGS_SECTIONS) {
    for (const item of searchSettings(section.label)) assert.ok(ids.has(item.section));
  }
});
test("自動スクロールの速度と長押しの案内を操作設定から見つけられる", () => {
  for (const query of ["自動スクロール", "オートスクロール", "長押し"]) {
    const item = searchSettings(query).find((entry) => entry.title === "自動スクロールの速度");
    assert.equal(item?.section, "interaction");
    assert.match(item.description, /フッター.*長押し/);
  }
});
test("レス取得間隔と自動更新を操作設定から見つけられる", () => {
  for (const query of ["レス取得間隔", "自動更新", "新着確認"]) {
    const item = searchSettings(query).find((entry) => entry.title === "自動スクロールのレス取得間隔");
    assert.equal(item?.section, "interaction");
    assert.match(item.description, /長押し/);
  }
});
