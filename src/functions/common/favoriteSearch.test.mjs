import assert from "node:assert/strict";
import test from "node:test";
import {
  createFavoriteResponseSearch,
  formatFavoriteResponseSearch,
  getFavoriteResponseSearchKey,
  normalizeFavoriteResponseSearches,
} from "./favoriteSearch.ts";

test("旧形式の検索語を通常AND検索として読み替える", () => {
  assert.deepEqual(normalizeFavoriteResponseSearches([" apple "]), [
    { query: "apple", orMode: false, regexMode: false },
  ]);
});

test("正規表現ではOR指定を無効化し、検索モードを含めて区別する", () => {
  const regex = createFavoriteResponseSearch(" foo.*bar ", true, true);
  assert.deepEqual(regex, { query: "foo.*bar", orMode: false, regexMode: true });
  assert.notEqual(
    getFavoriteResponseSearchKey(regex),
    getFavoriteResponseSearchKey(createFavoriteResponseSearch("foo.*bar", false, false)),
  );
  assert.equal(formatFavoriteResponseSearch(regex), "正規表現 · foo.*bar");
});

test("同じ検索条件の重複と破損値を除去して保存順を維持する", () => {
  assert.deepEqual(
    normalizeFavoriteResponseSearches([
      { query: "dog cat", orMode: true, regexMode: false },
      { query: "dog cat", orMode: true, regexMode: false },
      { query: "", orMode: false, regexMode: false },
      null,
    ]),
    [{ query: "dog cat", orMode: true, regexMode: false }],
  );
});
