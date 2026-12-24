/** 検索の対象、索引の寿命、更新後の検索結果を確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { componentFixture } from "../../../scripts/helpers/componentFixture.mjs";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";
import { createSearchQueryMatcher } from "../../functions/common/searchQuery.ts";

const { prepareThreadResponseSearch } = loadProjectModule(
  new URL("../../functions/thread/responseSearchMatcher.ts", import.meta.url),
);
function fixture() {
  const f = componentFixture();
  const { useThreadSearchResults } = loadProjectModule(new URL("./useThreadSearchResults.ts", import.meta.url), {
    react: f.react,
  });
  const cache = { current: null },
    own = new Set([1]),
    replies = new Set([2]);
  const render = ({ items, query, filters, regex, or }) => {
    const { searchMatcher } = prepareThreadResponseSearch(query, or, regex);
    return useThreadSearchResults(items, own, replies, {
      searchFilters: filters,
      searchMatcher,
      searchTextCacheRef: cache,
    });
  };
  return {
    cache,
    search: (items, query, filters = [], regex = false, or = false) =>
      f.render(render, { items, query, filters, regex, or }),
  };
}
function post(index, body) {
  return {
    index,
    hash: String(index),
    name: "名前",
    donguri: "Lv.1",
    wacchoi: "ab-test",
    id: "ID",
    secondaryId: "Second",
    body,
  };
}
test("フィルターの対象だけを索引化し、再検索と追加では既存レスの本文を読み直さない", () => {
  const { cache, search } = fixture();
  let reads = 0;
  const row = (index, body) => ({
    ...post(index, ""),
    get body() {
      reads++;
      return body;
    },
  });
  const items = [row(1, "Cat"), row(2, "Dog")];
  assert.equal(search(items, "cat", ["自分"]).length, 1);
  assert.equal(reads, 1);
  assert.equal(search(items, "CAT", ["自分"]).length, 1);
  assert.equal(reads, 1);
  assert.equal(search(items, "dog")[0].index, 2);
  assert.equal(reads, 2);
  assert.equal(search([...items, row(3, "Cat")], "cat").length, 2);
  assert.equal(reads, 3);
  assert.equal(search([row(1, "Dog")], "cat").length, 0);
  assert.equal(search(items, ""), items);
  assert.equal(cache.current, null);
});
test("日本語、引用符、欄をまたぐAND・OR、正規表現の原文を保つ", () => {
  const { search } = fixture();
  const items = [post(1, "猫の写真 CAT İ ẞ"), post(2, "猫 動画")];
  for (const [query, regex, or] of [
    ["名前 写真"],
    ['"猫 動画"'],
    ["second CAT"],
    ["写真 動画", false, true],
    ["Lv\\.1[\\s\\S]*CAT", true],
    ["[", true],
    ["猫"],
    ["ß"],
    ["\u0307"],
    ["ID\nSecond"],
  ]) {
    const matches = createSearchQueryMatcher(query, !!or, !!regex);
    const expected = items.filter((r) =>
      matches([r.name, r.donguri, r.wacchoi, r.id, r.secondaryId, r.body].join("\n")),
    );
    assert.deepEqual([...search(items, query, [], regex, or)], expected, query);
  }
});

test("直接照合は索引不要で、正規表現切替時には小文字化した索引を使い回さない", () => {
  const { cache, search } = fixture();
  const items = [post(1, "猫 CAT"), post(2, "猫 cat")];
  assert.equal(search(items, "猫"), items);
  assert.equal(cache.current, null);
  assert.equal(search(items, "cat"), items);
  const previous = cache.current;
  assert.equal(previous.texts.get(items[0]).endsWith("猫 cat"), true);
  assert.equal(search(items, " CAT", [], true), items);
  assert.notEqual(cache.current, previous);
  assert.equal(cache.current.texts.get(items[0]).endsWith("猫 CAT"), true);
  assert.equal(search(items, "CAT ", [], true).length, 0);
  assert.equal(search(items, "", ["自分"]).length, 1);
  assert.equal(cache.current, null);
});
