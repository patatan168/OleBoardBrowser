/** 背景取得の条件準備と、従来の文字列・正規表現一致を確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  BACKGROUND_DAT_INTERVAL_OPTIONS,
  createBackgroundDatTitleMatcher,
  getEnabledBackgroundDatTitleRules,
  matchesBackgroundDatTitle,
} from "./backgroundDatPolicy.ts";

test("一覧の照合器は条件を一度だけ準備し、不正な式・空条件・Unicodeを従来どおり扱う", () => {
  let reads = 0;
  const rules = [
    {
      get pattern() {
        reads += 1;
        return "ＥＸＰＯ";
      },
      regex: false,
    },
    { pattern: "^Part\\s*\\d+$", regex: true },
    { pattern: "[", regex: true },
  ];
  const matches = createBackgroundDatTitleMatcher(rules);
  for (let i = 0; i < 100; i += 1) {
    assert.equal(matches("ｅｘｐｏ 総合"), true);
    assert.equal(matches("Part 42"), true);
    assert.equal(matches("対象外"), false);
  }
  assert.equal(reads, 1);
  assert.equal(createBackgroundDatTitleMatcher([])("任意"), false);
  assert.equal(createBackgroundDatTitleMatcher([{ pattern: "", regex: false }])(""), true);
});

test("バックグラウンドDAT取得間隔に2時間と4時間を選択できる", () => {
  assert.equal(BACKGROUND_DAT_INTERVAL_OPTIONS.includes(120), true);
  assert.equal(BACKGROUND_DAT_INTERVAL_OPTIONS.includes(240), true);
});

test("通常条件は大文字小文字を区別せずスレタイの部分一致で判定する", () => {
  assert.equal(matchesBackgroundDatTitle("Expo 57 総合スレ", [{ pattern: "expo 57", regex: false }]), true);
  assert.equal(matchesBackgroundDatTitle("Expo 56 総合スレ", [{ pattern: "expo 57", regex: false }]), false);
});

test("正規表現条件はいずれか一つへ一致すれば取得対象にする", () => {
  const rules = [
    { pattern: "^避難所$", regex: true },
    { pattern: "Part\\s*\\d+", regex: true },
  ];
  assert.equal(matchesBackgroundDatTitle("雑談 Part 42", rules), true);
  assert.equal(matchesBackgroundDatTitle("避難所 2", rules), false);
});

test("壊れた正規表現が混入しても他の条件を判定する", () => {
  assert.equal(
    matchesBackgroundDatTitle("取得対象", [
      { pattern: "[", regex: true },
      { pattern: "取得", regex: false },
    ]),
    true,
  );
});

test("有効な板だけ一覧表示用の取得条件を返す", () => {
  const titleRules = [{ pattern: "Expo", regex: false }];
  const settings = {
    enabled: true,
    intervalMinutes: 60,
    boards: [{ boardUrl: "https://example.com/test/", boardName: "テスト", titleRules }],
  };

  assert.deepEqual(getEnabledBackgroundDatTitleRules(settings, "https://example.com/test"), titleRules);
  assert.deepEqual(getEnabledBackgroundDatTitleRules({ ...settings, enabled: false }, "https://example.com/test/"), []);
  assert.deepEqual(getEnabledBackgroundDatTitleRules(settings, "https://example.com/other/"), []);
});
