import assert from "node:assert/strict";
import test from "node:test";
import {
  filterResponseMemos,
  filterResponseMemosByDateRange,
  formatResponseMemoSavedDate,
  formatResponseMemoWithMetadata,
  getResponseMemoDisplayTitle,
  hasResponseMemoMetadata,
  normalizeResponseMemos,
  normalizeResponseMemoTitle,
} from "./responseMemo.ts";

const entry = {
  id: "https://example.com/test/read.cgi/news/1/23",
  body: "保存する本文です",
  responseHeader: "23 名無しさん 2026/09/02 ID:abc",
  responseNumber: 23,
  responseUrl: "https://example.com/test/read.cgi/news/1/23",
  threadTitle: "テストスレッド",
  threadUrl: "https://example.com/test/read.cgi/news/1/",
  boardName: "ニュース板",
  savedAt: new Date(2026, 8, 2, 12).getTime(),
};

const manualEntry = {
  ...entry,
  id: "manual:1",
  responseHeader: "",
  responseNumber: 0,
  responseUrl: "",
  threadTitle: "",
  threadUrl: "",
  boardName: "",
  sourceType: "manual",
};

test("検索用タイトルを整形し、空欄を未設定として扱う", () => {
  assert.equal(normalizeResponseMemoTitle("  後で\n 読む  "), "後で 読む");
  assert.equal(normalizeResponseMemoTitle("\n\t"), undefined);
});

test("タイトル、本文、保存元メタ情報をAND検索できる", () => {
  const titled = { ...entry, title: "重要メモ" };
  assert.deepEqual(filterResponseMemos([titled], "重要 本文"), [titled]);
  assert.deepEqual(filterResponseMemos([titled], "ニュース abc"), [titled]);
  assert.deepEqual(filterResponseMemos([titled], "重要 不一致"), []);
});

test("メタ情報ありのコピーはヘッダー、本文、空行、スレタイ、レスURLの順にする", () => {
  assert.equal(
    formatResponseMemoWithMetadata(entry),
    "23 名無しさん 2026/09/02 ID:abc\n保存する本文です\n\nテストスレッド\nhttps://example.com/test/read.cgi/news/1/23",
  );
});

test("一覧の日付は投稿日時ではなくメモを追加したローカル日を表示する", () => {
  assert.equal(formatResponseMemoSavedDate(entry.savedAt), "2026/09/02");
});

test("一覧タイトルは検索用タイトルを優先し、未設定時は空白を除いた本文先頭20文字にする", () => {
  assert.equal(getResponseMemoDisplayTitle({ ...entry, title: "検索用タイトル" }), "検索用タイトル");
  assert.equal(
    getResponseMemoDisplayTitle({
      ...entry,
      body: "  一二三四五\n六七八九十　十一十二十三十四十五十六十七十八十九二十  二十一",
    }),
    "一二三四五六七八九十十一十二十三十四十五",
  );
});

test("不正な保存項目を除外し、新しい順に並べる", () => {
  const newer = { ...entry, id: `${entry.id}-2`, responseUrl: `${entry.responseUrl}?v=2`, savedAt: entry.savedAt + 1 };
  assert.deepEqual(normalizeResponseMemos([entry, { broken: true }, newer]), [newer, entry]);
});

test("手入力メモを保存値として受け入れ、メタ情報付きコピー対象から除外する", () => {
  assert.deepEqual(normalizeResponseMemos([manualEntry]), [manualEntry]);
  assert.equal(hasResponseMemoMetadata(entry), true);
  assert.equal(hasResponseMemoMetadata(manualEntry), false);
});

test("メモ追加日の期間で削除対象を選べる", () => {
  const before = { ...entry, id: "before", savedAt: new Date(2026, 7, 31, 23).getTime() };
  const end = { ...manualEntry, id: "end", savedAt: new Date(2026, 8, 2, 23).getTime() };
  assert.deepEqual(
    filterResponseMemosByDateRange([before, entry, end], "2026-09-01", "2026-09-02").map((item) => item.id),
    [entry.id, "end"],
  );
  assert.throws(() => filterResponseMemosByDateRange([entry], "", ""), /開始日または終了日/u);
});
