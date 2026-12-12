import assert from "node:assert/strict";
import test from "node:test";
import {
  createResponseAliasMap,
  getResponseAliasName,
  normalizeResponseAliases,
  validateResponseAliasDraft,
} from "./responseAliasStorage.ts";

const createRule = (overrides) => ({
  id: "rule",
  boardUrl: "https://example.com/test",
  kind: "id",
  pattern: "primary",
  patternKind: "exact",
  name: "ID名",
  enabled: true,
  createdAt: 1,
  ...overrides,
});

test("旧形式を完全一致ルールへ移行し、不正項目と同一条件の古い値を除く", () => {
  assert.deepEqual(
    normalizeResponseAliases([
      { boardUrl: "https://example.com/test/", kind: "id", identity: " abc ", name: " 古い名前 " },
      { boardUrl: "https://example.com/test", kind: "id", identity: "abc", name: "新しい名前" },
      { boardUrl: "", kind: "id", identity: "abc", name: "無効" },
      { boardUrl: "https://example.com/test", kind: "name", identity: "abc", name: "無効" },
    ]),
    [
      {
        id: "legacy-1",
        boardUrl: "https://example.com/test",
        kind: "id",
        pattern: "abc",
        patternKind: "exact",
        name: "新しい名前",
        enabled: true,
        createdAt: 1,
      },
    ],
  );
});

test("ワッチョイ、ID、第2IDを別の対象として順番に表示名を解決する", () => {
  const aliases = createResponseAliasMap([
    createRule({ id: "primary", pattern: "primary", name: "ID名" }),
    createRule({ id: "secondary", kind: "secondaryId", pattern: "secondary", name: "第2ID名" }),
    createRule({ id: "wacchoi", kind: "wacchoi", pattern: "abcd-EFGH", name: "ワッチョイ名" }),
  ]);

  assert.equal(
    getResponseAliasName(aliases, { wacchoi: "abcd-EFGH", id: "primary", secondaryId: "secondary" }),
    "ワッチョイ名",
  );
  assert.equal(getResponseAliasName(aliases, { wacchoi: "", id: "primary", secondaryId: "secondary" }), "ID名");
  assert.equal(getResponseAliasName(aliases, { wacchoi: "", id: "", secondaryId: "secondary" }), "第2ID名");
  assert.equal(getResponseAliasName(aliases, { wacchoi: "", id: "secondary", secondaryId: "" }), null);
  assert.equal(getResponseAliasName(aliases, { wacchoi: "", id: "", secondaryId: "primary" }), null);
});

test("部分一致と正規表現を判定し、同種では新しいルールを優先する", () => {
  const aliases = createResponseAliasMap([
    createRule({ id: "text", pattern: "abc", patternKind: "text", name: "部分一致", createdAt: 1 }),
    createRule({ id: "regex", pattern: "^abc\\d+$", patternKind: "regex", name: "正規表現", createdAt: 2 }),
  ]);

  assert.equal(getResponseAliasName(aliases, { wacchoi: "", id: "abc123", secondaryId: "" }), "正規表現");
  assert.equal(getResponseAliasName(aliases, { wacchoi: "", id: "xabcx", secondaryId: "" }), "部分一致");
});

test("不正な正規表現を保存前に拒否する", () => {
  assert.equal(
    validateResponseAliasDraft({
      boardUrl: "https://example.com/test",
      kind: "id",
      pattern: "[",
      patternKind: "regex",
      name: "名前",
    }),
    "正規表現が正しくありません",
  );
});
