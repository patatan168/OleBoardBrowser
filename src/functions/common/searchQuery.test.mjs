import assert from "node:assert/strict";
import test from "node:test";
import {
  createSearchQueryMatcher,
  getSearchQueryTerms,
  getSearchRegexError,
  hasSearchQuery,
  matchesSearchQuery,
} from "./searchQuery.ts";

test("OR検索ONでは半角スペースで区切ったいずれかの語に一致する", () => {
  assert.deepEqual(getSearchQueryTerms("apple  orange"), ["apple", "orange"]);
  assert.equal(matchesSearchQuery("orange juice", "apple orange", true), true);
  assert.equal(matchesSearchQuery("grape juice", "apple orange", true), false);
});

test("AND検索では半角スペースで区切ったすべての語を必要とする", () => {
  assert.deepEqual(getSearchQueryTerms("6d- テスト"), ["6d-", "テスト"]);
  assert.equal(matchesSearchQuery("名前 6d- 本文 テスト", "6d- テスト", false), true);
  assert.equal(matchesSearchQuery("名前 6d- 本文", "6d- テスト", false), false);
});

test("全角スペースは検索語の区切りにしない", () => {
  assert.deepEqual(getSearchQueryTerms("東京　大阪"), ["東京　大阪"]);
});

test("二重引用符内の英単語を連続フレーズとしてAND検索する", () => {
  assert.deepEqual(getSearchQueryTerms('"New York" test'), ["new york", "test"]);
  assert.equal(matchesSearchQuery("New Yorkでtestを行う", '"New York" test', false), true);
  assert.equal(matchesSearchQuery("New Jersey and Yorkでtestを行う", '"New York" test', false), false);
});

test("引用符が閉じられていなくても末尾までをフレーズとして検索する", () => {
  assert.deepEqual(getSearchQueryTerms('prefix "New York'), ["prefix", "new york"]);
});

test("引用符内ではエスケープした二重引用符を検索文字として扱う", () => {
  assert.deepEqual(getSearchQueryTerms('"say \\"hello\\""'), ['say "hello"']);
});

test("解析済みの検索条件を複数候補へ再利用できる", () => {
  const matches = createSearchQueryMatcher("apple orange", false);
  assert.equal(matches("orange and apple"), true);
  assert.equal(matches("orange only"), false);
});

test("正規表現検索は入力全体を大文字小文字を区別せず判定する", () => {
  assert.equal(matchesSearchQuery("Error 503", "error\\s+[0-9]{3}", false, true), true);
  assert.equal(matchesSearchQuery("Error abc", "error\\s+[0-9]{3}", false, true), false);
});

test("不正な正規表現はエラーを返し、候補には一致させない", () => {
  assert.equal(getSearchRegexError("["), "正規表現の形式が正しくありません");
  assert.equal(getSearchRegexError("valid.*"), null);
  assert.equal(createSearchQueryMatcher("[", false, true)("["), false);
});

test("入力直後の検索開始判定と描画時の語句解析が引用符や空白でも一致する", () => {
  for (const q of ["", '""', ' " " ', '"\\""', "  \t　 ", '\n"\n"', "a", "猫", '"a b"', "["]) {
    assert.equal(hasSearchQuery(q, false), getSearchQueryTerms(q).length > 0, q);
    assert.equal(hasSearchQuery(q, true), q.trim().length > 0, q);
  }
});
