/** 索引だけを直近1構成で再利用し、設定変更・連鎖・メモリー解放を正しく反映する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

/** 組込み検索の準備回数を観測し、時間しきい値を使わず索引再利用と解放を検証する。 */
function fixture() {
  let preparations = 0;
  let expressionTests = 0;
  let cleanup;
  class ObservedRegExp extends RegExp {
    constructor(...args) {
      super(...args);
      preparations += 1;
    }
    test(value) {
      expressionTests += 1;
      return super.test(value);
    }
  }
  const api = loadProjectModule(
    new URL("./ngRuleApplication.ts", import.meta.url),
    {
      "@react-native-async-storage/async-storage": {},
      "../common/runtimeMemoryCleanup.ts": {
        registerRuntimeMemoryCleanup: (key, clear) => {
          assert.equal(key, "ng-rule-matchers");
          cleanup = clear;
        },
      },
    },
    { RegExp: ObservedRegExp },
  );
  return {
    api,
    preparations: () => preparations,
    expressionTests: () => expressionTests,
    cleanup: () => {
      assert.ok(cleanup);
      cleanup();
    },
  };
}
const board = "https://example.test/board";
const rules = () =>
  Array.from({ length: 32 }, (_, i) => ({
    id: `rule-${i}`,
    field: "body",
    pattern: `${i % 2 ? "A" : "B"}対象-${i}`,
    patternKind: "text",
    scope: "global",
    boardUrl: null,
    displayMode: "tap-to-reveal",
    chain: false,
    enabled: true,
    createdAt: 0,
  }));
const posts = () =>
  Array.from({ length: 32 }, (_, i) => ({
    index: i + 1,
    body: "safe",
    name: "名前",
    id: "SHARED",
    secondaryId: "",
    wacchoi: "",
    anchorTargets: [],
  }));
const plain = (map) => JSON.parse(JSON.stringify([...map]));
/** コピーしたcompiled要素は従来の直接照合へ進むため、キャッシュなしの結果と比較できる。 */
function compare(api, data, compiled) {
  const expected = api.createNgMatchesByIndex(
    data,
    compiled.map((entry) => ({ ...entry })),
  );
  const actual = api.createNgMatchesByIndex(data, compiled);
  assert.deepEqual(plain(actual), plain(expected));
  return actual;
}

test("同じ設定の別コンパイルは索引を再利用し、別設定とメモリー解放後は作り直す", () => {
  const f = fixture();
  const raw = rules();
  const data = posts();
  assert.equal(f.api.createNgMatchesByIndex(data, f.api.compileNgRules(raw, board)).size, 0);
  const first = f.preparations();
  assert.ok(first > 0);
  f.api.createNgMatchesByIndex(
    data,
    f.api.compileNgRules(
      raw.map((r) => ({ ...r, id: `new-${r.id}` })),
      board,
    ),
  );
  assert.equal(f.preparations(), first);
  const other = raw.map((r) => ({ ...r, pattern: `${r.pattern}-changed` }));
  f.api.createNgMatchesByIndex(data, f.api.compileNgRules(other, board));
  assert.ok(f.preparations() > first);
  const changed = f.preparations();
  f.api.createNgMatchesByIndex(data, f.api.compileNgRules(raw, board));
  assert.ok(f.preparations() > changed, "直近1構成だけを保持する");
  f.cleanup();
  const cleared = f.preparations();
  f.api.createNgMatchesByIndex(data, f.api.compileNgRules(raw, board));
  assert.ok(f.preparations() > cleared);
  f.api.createNgMatchesByIndex(data, []);
  const removed = f.preparations();
  f.api.createNgMatchesByIndex(data, f.api.compileNgRules(raw, board));
  assert.ok(f.preparations() > removed, "レスNGをすべて削除した後は以前の索引を保持しない");
});

test("索引を再利用しても値キャッシュはモデルごとに空へ戻し、次のスレでも繰り返しIDをまとめる", () => {
  const f = fixture();
  const raw = rules().map((r) => ({ ...r, field: "id", patternKind: "regex", pattern: "^never$" }));
  const sample = posts()[0];
  const first = Array.from({ length: 320 }, (_, i) => ({ ...sample, index: i + 1, id: `UNIQUE-${i}` }));
  f.api.createNgMatchesByIndex(first, f.api.compileNgRules(raw, board));
  const before = f.expressionTests();
  f.api.createNgMatchesByIndex(
    posts().map((p) => ({ ...p, id: "REPEATED" })),
    f.api.compileNgRules(raw, board),
  );
  assert.equal(f.expressionTests() - before, raw.length * 2, "主ID1種類と空の第2IDだけを照合する");
});

test("IDだけを変えた構成にも現在のruleIdを返し、古いルールの変更を持ち込まない", () => {
  const f = fixture();
  const raw = rules();
  const data = posts();
  Object.assign(raw[0], { field: "id", patternKind: "regex", pattern: "^SHARED$" });
  Object.assign(raw[1], { pattern: "blocked", displayMode: "hide", chain: true });
  data[0].body = "blocked";
  compare(f.api, data, f.api.compileNgRules(raw, board));
  const next = raw.map((r) => ({ ...r, id: `next-${r.id}` }));
  const compiled = f.api.compileNgRules(next, board);
  assert.equal(compare(f.api, data, compiled).get(2).ruleId, "next-rule-0");
  Object.assign(raw[0], { displayMode: "hide", chain: true });
  Object.assign(raw[1], { displayMode: "tap-to-reveal", chain: false });
  assert.deepEqual(JSON.parse(JSON.stringify(compare(f.api, data, compiled).get(2))), {
    displayMode: "tap-to-reveal",
    ruleId: "next-rule-0",
    chain: false,
  });
  next[0].pattern = "^OTHER$";
  assert.equal(compare(f.api, data, compiled).get(2).ruleId, "next-rule-0", "既存regexはコンパイル時の式を使う");
  const changed = f.api.compileNgRules(next, board);
  assert.equal(compare(f.api, data, changed).get(2), undefined);
  changed[0].test = () => true;
  assert.equal(compare(f.api, data, changed).get(2).ruleId, "next-rule-0");
});

test("同じcompiled列の通常文字列・対象欄・表示方法・連鎖の変更を再利用前に反映する", () => {
  const f = fixture();
  const raw = rules();
  const data = posts();
  const compiled = f.api.compileNgRules(raw, board);
  assert.equal(compare(f.api, data, compiled).size, 0);
  Object.assign(raw[0], { pattern: "safe", displayMode: "hide", chain: true });
  assert.equal(compare(f.api, data, compiled).get(2).chain, true);
  Object.assign(raw[0], { field: "id", pattern: "SHARED", displayMode: "tap-to-reveal", chain: false });
  assert.equal(compare(f.api, data, compiled).get(2).chain, false);
  raw[0].field = "title";
  assert.equal(compare(f.api, data, compiled).size, 0);
});

test("索引が同じでも連鎖は現在の安価から再計算し、本文を変更したレスも判定し直す", () => {
  const f = fixture();
  const raw = rules();
  const data = posts();
  Object.assign(raw[0], { pattern: "blocked", chain: true, displayMode: "hide" });
  data[0].body = "blocked";
  const compiled = f.api.compileNgRules(raw, board);
  assert.equal(compare(f.api, data, compiled).get(2), undefined);
  data[1].anchorTargets = [1];
  assert.equal(compare(f.api, data, compiled).get(2).chain, true);
  data[0].body = "safe";
  assert.equal(compare(f.api, data, compiled).size, 0);
});
