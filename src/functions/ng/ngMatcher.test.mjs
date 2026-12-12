/** 大量NGの索引を従来の照合と比較し、優先順位・UTF-16・正規表現・メモリー上限を検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

const ng = loadProjectModule(new URL("./ngRuleApplication.ts", import.meta.url), {
  "@react-native-async-storage/async-storage": {},
});
const matcher = loadProjectModule(new URL("./ngMatcher.ts", import.meta.url));
const board = "https://example.test/board";
const rule = (i, changes = {}) => ({
  id: `rule-${i}`,
  field: "body",
  pattern: `検証NG-${i}`,
  patternKind: "text",
  scope: "global",
  boardUrl: null,
  displayMode: "tap-to-reveal",
  chain: false,
  enabled: true,
  createdAt: 0,
  ...changes,
});
const post = (index, changes = {}) => ({
  index,
  name: "名無しさん",
  id: "ABC",
  secondaryId: "SIDE",
  wacchoi: "ab12-test",
  body: "通常の本文",
  anchorTargets: [],
  ...changes,
});
const plain = (value) => JSON.parse(JSON.stringify(value));
const entries = (map) => plain([...map]);
/** コピーしたコンパイル済み要素は索引化しないため、従来の照合経路を対照として使える。 */
function compare(posts, raw) {
  // 少数レスの直接照合とは別に、索引を使う件数でも同じ入力を検証する。
  const lastIndex = posts.at(-1)?.index ?? 0;
  posts = [
    ...posts,
    ...Array.from({ length: Math.max(0, 32 - posts.length) }, (_, i) =>
      post(lastIndex + i + 1, { body: "", name: "dummy", id: "", secondaryId: "", wacchoi: "" }),
    ),
  ];
  const compiled = ng.compileNgRules(raw, board);
  const expected = ng.createNgMatchesByIndex(
    posts,
    compiled.map((item) => ({ ...item })),
  );
  const actual = ng.createNgMatchesByIndex(posts, compiled);
  assert.deepEqual(entries(actual), entries(expected));
  return actual;
}

test("疎なルール配列でも順序と適用範囲を保ち、別のコンパイルへtest変更を漏らさない", () => {
  const raw = new Array(50);
  raw[2] = rule(2, { pattern: "abc", displayMode: "hide" });
  raw[5] = rule(5, { enabled: false, patternKind: "regex", pattern: "[" });
  raw[6] = rule(6, { scope: "board", boardUrl: "https://example.test/other/", patternKind: "regex", pattern: "[" });
  raw[48] = rule(48, { pattern: "abc", patternKind: "regex", chain: true });
  const compiled = ng.compileNgRules(raw, board);
  assert.equal(compiled.length, 2);
  assert.equal(compiled[0].rule, raw[2]);
  assert.equal(compiled[1].rule, raw[48]);
  compiled[0].test = () => false;
  const fresh = ng.compileNgRules(raw, board);
  assert.equal(fresh[0].test("abc"), true);
  assert.notEqual(fresh[0], compiled[0]);
});

test("重なる接尾辞・重複と全欄の一致でも、最初のhideと後続のchainを維持する", () => {
  const raw = Array.from({ length: 40 }, (_, i) => rule(i));
  raw[0] = rule(0, { pattern: "he" });
  raw[1] = rule(1, { field: "name", pattern: "名無し", displayMode: "hide" });
  raw[2] = rule(2, { pattern: "she", displayMode: "hide" });
  raw[30] = rule(30, { field: "id", pattern: "SIDE", chain: true });
  raw[39] = rule(39, { pattern: "hers" });
  const result = compare(
    [post(1, { body: "ushers" }), post(2, { name: "返信", id: "", secondaryId: "", anchorTargets: [1] })],
    raw,
  );
  assert.deepEqual(plain(result.get(1)), { displayMode: "hide", ruleId: "rule-1", chain: true });
  assert.equal(result.get(2).ruleId, "rule-1");
});

test("hideがなければ最後の一致を選び、連鎖は全一致のORにする", () => {
  const raw = Array.from({ length: 50 }, (_, i) => rule(i, { pattern: "a", chain: i === 0 }));
  const result = compare([post(1, { body: "aaaa" })], raw);
  assert.deepEqual(plain(result.get(1)), { displayMode: "tap-to-reveal", ruleId: "rule-49", chain: true });
});

test("同じIDの再利用に、別のレスの本文hideと連鎖指定を混ぜない", () => {
  const raw = Array.from({ length: 32 }, (_, i) => rule(i));
  raw[0] = rule(0, { field: "id", pattern: "SHARED" });
  raw[1] = rule(1, { pattern: "blocked", displayMode: "hide", chain: true });
  const result = compare(
    Array.from({ length: 32 }, (_, i) =>
      post(i + 1, {
        id: "SHARED",
        secondaryId: "",
        body: i === 0 ? "blocked" : "safe",
      }),
    ),
    raw,
  );
  assert.deepEqual(plain(result.get(1)), { displayMode: "hide", ruleId: "rule-1", chain: true });
  for (let i = 2; i <= 32; i += 1) {
    assert.deepEqual(plain(result.get(i)), { displayMode: "tap-to-reveal", ruleId: "rule-0", chain: false });
  }
});

test("UTF-16の部分一致・大小区別と正規表現iuの意味を変えない", () => {
  const patterns = ["😀", "\ude00", "\ud83d", "ABC", "abc", "は", "ば", "が", "か\u3099", "\u0000", ""];
  const raw = Array.from({ length: 40 }, (_, i) =>
    rule(i, { pattern: patterns[i % patterns.length], chain: i === 22 }),
  );
  raw.push(rule(40, { field: "id", pattern: "k|s", patternKind: "regex", displayMode: "hide" }));
  compare(
    patterns.map((body, i) => post(i + 1, { body: `前${body}後`, id: i % 2 ? "K" : "ſ" })),
    raw,
  );
});

test("スレタイNGを索引化し、レス用ルールはタイトルへ適用しない", () => {
  const raw = Array.from({ length: 100 }, (_, i) => rule(i, { field: i % 3 === 0 ? "title" : "body" }));
  raw.push(rule(100, { field: "title", pattern: "^対象.+$", patternKind: "regex" }));
  const compiled = ng.compileNgRules(raw, board);
  const match = ng.createNgThreadTitleMatcher(compiled);
  for (const title of ["通常の題名", "検証NG-0の題名", "検証NG-1", "対象スレッド", "検証NG-99"]) {
    assert.equal(match(title), ng.matchesNgThreadTitle(title, compiled));
  }
});

test("開始文字が正規表現の記号・改行・サロゲートでも、文字列NGの意味を保つ", () => {
  const prefixes = [
    "[",
    "]",
    "-",
    "^",
    "\\",
    "\n",
    "\r",
    "\0",
    "\ud83d",
    "\ude00",
    "K",
    "ſ",
    ".",
    "*",
    "?",
    "(",
    ")",
    "{",
    "}",
    "/",
    "\u2028",
    "\u2029",
  ];
  const raw = prefixes.map((prefix, i) =>
    rule(i, {
      pattern: `${prefix}対象`,
      displayMode: i % 3 ? "tap-to-reveal" : "hide",
      chain: i % 5 === 0,
    }),
  );
  const bodies = [
    "一致しない通常の文章を確認します。".repeat(100),
    "k対象",
    "s対象",
    "😀対象",
    ...prefixes.map((prefix) => `一致しない文章${prefix}対象`),
    prefixes.map((prefix) => `${prefix}対象`).join("合間"),
    "",
  ];
  compare(
    bodies.map((body, i) => post(i + 1, { body })),
    raw,
  );
});

test("開始文字が256種類を超える索引でも、先頭と途中の一致を取りこぼさない", () => {
  const raw = Array.from({ length: 600 }, (_, i) =>
    rule(i, { pattern: `${String.fromCharCode(0x3000 + i)}対象`, chain: i % 7 === 0 }),
  );
  compare(
    raw.filter((_, i) => i % 19 === 0).map((r, i) => post(i + 1, { body: `先行する本文${r.pattern}後続する本文` })),
    raw,
  );
});

test("NG対象欄だけを一度読み、5000ルールでも本文を5000回読み出さない", () => {
  let reads = 0;
  const posts = Array.from({ length: 32 }, (_, i) =>
    Object.defineProperty(post(i + 1), "body", {
      get() {
        reads++;
        return "規制語を含まない本文";
      },
    }),
  );
  const compiled = ng.compileNgRules(
    Array.from({ length: 5000 }, (_, i) => rule(i)),
    board,
  );
  assert.equal(ng.createNgMatchesByIndex(posts, compiled).size, 0);
  assert.equal(reads, 32);
  const names = ng.compileNgRules(
    Array.from({ length: 30 }, (_, i) => rule(i, { field: "name" })),
    board,
  );
  const onlyName = Object.defineProperty({ index: 2, name: "通常名" }, "body", {
    get() {
      throw Error("不要な本文走査");
    },
  });
  assert.equal(ng.createNgMatchesByIndex([onlyName], names).size, 0);
});

test("繰り返すID・第2IDの正規表現判定と、256件を超える異なる値でも結果を維持する", () => {
  const raw = Array.from({ length: 40 }, (_, i) =>
    rule(i, {
      field: i % 2 ? "id" : "name",
      patternKind: "regex",
      pattern: i % 2 ? "^SIDE|USER[12]$" : "^検証[12]$",
      displayMode: i % 3 ? "tap-to-reveal" : "hide",
      chain: i % 7 === 0,
    }),
  );
  const posts = Array.from({ length: 600 }, (_, i) =>
    post(i + 1, {
      name: `検証${i % 9}`,
      id: `USER${i}`,
      secondaryId: i % 2 ? "SIDE" : "",
      anchorTargets: i ? [i] : [],
    }),
  );
  compare(posts, raw);
});

test("索引ノード上限に達しても線形照合へ戻り、結果やルール順を変えない", () => {
  const raw = Array.from({ length: 32 }, (_, i) => ({
    order: i,
    pattern: `${i}:長い語句`.repeat(10),
    test: () => false,
    match: { displayMode: i % 2 ? "hide" : "tap-to-reveal", ruleId: `${i}`, chain: i === 31 },
  }));
  const budget = { remaining: 8 };
  const match = matcher.createNgFieldMatcher(raw, budget, false);
  assert.equal(budget.remaining, 0);
  const result = match(raw[31].pattern);
  assert.deepEqual(plain(result), { hide: 31, reveal: -1, chain: true });
  assert.equal(match("何も一致しない"), null);
});

test("コンパイル後のルール変更とtest差し替えも従来の判定へ反映する", () => {
  const raw = Array.from({ length: 30 }, (_, i) => rule(i));
  const compiled = ng.compileNgRules(raw, board);
  raw[0].pattern = "変更後";
  raw[0].displayMode = "hide";
  raw[0].chain = true;
  const posts = Array.from({ length: 32 }, (_, i) => post(i + 1, { body: i === 0 ? "変更後" : "通常" }));
  assert.deepEqual(
    entries(ng.createNgMatchesByIndex(posts, compiled)),
    entries(
      ng.createNgMatchesByIndex(
        posts,
        compiled.map((item) => ({ ...item })),
      ),
    ),
  );
  const calls = [];
  compiled[29].test = (value) => {
    calls.push(value);
    return true;
  };
  const actual = ng.createNgMatchesByIndex(posts, compiled);
  const expected = ng.createNgMatchesByIndex(
    posts,
    compiled.map((item) => ({ ...item })),
  );
  assert.deepEqual(entries(actual), entries(expected));
  assert.equal(calls.length, posts.length * 2);
});

test("500種類のルール構成で、板範囲・無効・正規表現・連鎖を従来経路と照合する", () => {
  let seed = 924731;
  const random = (n) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % n;
  };
  const words = ["対象", "名無し", "ABC", "SIDE", "ab12", "😀", "a", "aa", "he", "she", "hers", "x", ""];
  for (let trial = 0; trial < 500; trial++) {
    const raw = Array.from({ length: 160 + random(100) }, (_, i) => {
      const regex = random(4) === 0;
      return rule(i, {
        field: ["name", "id", "body", "wacchoi", "title"][random(5)],
        pattern: regex
          ? ["^ABC$", "a+", "(対象|名無し)", "(?<x>he)\\k<x>", "\\p{Letter}{2}"][random(5)]
          : words[random(words.length)],
        patternKind: regex ? "regex" : "text",
        enabled: random(8) !== 0,
        scope: random(3) === 0 ? "board" : "global",
        boardUrl: random(2) ? board : `${board}-other`,
        displayMode: random(3) === 0 ? "hide" : "tap-to-reveal",
        chain: random(4) === 0,
      });
    });
    const posts = Array.from({ length: 30 }, (_, i) =>
      post(i + 1, {
        name: words[random(words.length)],
        id: words[random(words.length)],
        secondaryId: words[random(words.length)],
        wacchoi: words[random(words.length)],
        body: words[random(words.length)] + words[random(words.length)],
        anchorTargets: [random(32), random(32)],
      }),
    );
    compare(posts, raw);
  }
});
