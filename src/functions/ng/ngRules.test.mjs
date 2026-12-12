/** 範囲・一致方法・優先順位・過去安価への連鎖・保存形式を実際のNGエンジンで検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

const ng = {
  ...loadProjectModule(new URL("./ngRules.ts", import.meta.url)),
  ...loadProjectModule(new URL("./ngRuleApplication.ts", import.meta.url)),
};
const board = "https://example.test/board";
const draft = (overrides = {}) => ({
  field: "body",
  pattern: "対象",
  patternKind: "text",
  scope: "board",
  boardUrl: board,
  displayMode: "tap-to-reveal",
  chain: false,
  ...overrides,
});
const response = (index, body, targets = []) => ({
  index,
  body,
  name: "検証名",
  id: "ABC",
  secondaryId: "SECOND",
  wacchoi: "ab12-test",
  anchorTargets: targets,
});

test("全板NGと板内NGを分けて保存し、旧配列と同じ優先順で読み込む", async () => {
  const otherBoard = "https://example.test/elsewhere";
  const rules = [
    ng.createNgRule(draft({ boardUrl: otherBoard, pattern: "別板" })),
    ng.createNgRule(draft({ pattern: "板内", displayMode: "hide" })),
    ng.createNgRule(draft({ scope: "global", pattern: "板内" })),
    ng.createNgRule(draft({ pattern: "再び板内" })),
  ];
  let stored = JSON.stringify(rules);
  const api = loadProjectModule(new URL("./ngRuleStorage.ts", import.meta.url), {
    "@react-native-async-storage/async-storage": {
      getItem: async () => stored,
      setItem: async (_, value) => {
        stored = value;
      },
    },
  });
  const legacy = await api.loadNgRules();
  await api.saveNgRules(legacy);
  const buckets = JSON.parse(stored);
  assert.deepEqual(
    buckets.global.map(([index]) => index),
    [2],
  );
  assert.deepEqual(
    buckets.boards[board].map(([index]) => index),
    [1, 3],
  );
  assert.deepEqual(
    buckets.boards[otherBoard].map(([index]) => index),
    [0],
  );
  assert.equal(JSON.stringify(await api.loadNgRules()), JSON.stringify(legacy));
  buckets.global[0][0] = 1;
  stored = JSON.stringify(buckets);
  await assert.rejects(api.loadNgRules(), /保存データを読み込めません/);
});

test("NGの保存失敗後も後続の保存を実行し、読込は先行する保存を待つ", async () => {
  const firstWrite = Promise.withResolvers();
  const finishWrite = Promise.withResolvers();
  const first = ng.createNgRule(draft({ pattern: "失敗する変更" }));
  const second = ng.createNgRule(draft({ pattern: "保存する変更" }));
  let stored = null;
  let reads = 0;
  let writes = 0;
  const api = loadProjectModule(new URL("./ngRuleStorage.ts", import.meta.url), {
    "@react-native-async-storage/async-storage": {
      getItem: async () => {
        reads++;
        return stored;
      },
      setItem: async (_key, value) => {
        if (++writes === 1) {
          firstWrite.resolve();
          await finishWrite.promise;
          throw Error("disk");
        }
        stored = value;
      },
    },
  });
  const rejected = assert.rejects(api.saveNgRules([first]), /disk/);
  await firstWrite.promise;
  const saved = api.saveNgRules([second]);
  const loaded = api.loadNgRules();
  await new Promise((resolve) => setImmediate(resolve));
  const observedBeforeRelease = { reads, writes };
  finishWrite.resolve();
  await Promise.all([rejected, saved]);
  assert.deepEqual(observedBeforeRelease, { reads: 0, writes: 1 });
  assert.equal((await loaded)[0].pattern, second.pattern);
});

test("レスNGがなければ本文を読み出さず、空の判定結果を返す", () => {
  let visits = 0;
  const posts = [
    Object.defineProperty({ index: 1 }, "body", {
      get() {
        throw Error("不要な本文走査");
      },
    }),
  ];
  posts[Symbol.iterator] = function* () {
    visits++;
    yield this[0];
  };
  assert.equal(ng.createNgMatchesByIndex(posts, []).size, 0);
  const titleOnly = ng.compileNgRules([ng.createNgRule(draft({ field: "title" }))], board);
  assert.equal(ng.createNgMatchesByIndex(posts, titleOnly).size, 0);
  assert.equal(visits, 0);
});

test("NGで除外されないレス列は再利用し、非表示とタップ解除を区別する", () => {
  const posts = [response(1, "one"), response(2, "two"), response(3, "three")];
  const matches = new Map([
    [1, { displayMode: "hide" }],
    [2, { displayMode: "tap-to-reveal" }],
  ]);
  assert.equal(ng.filterNgResponses(posts, new Map(), "hide"), posts);
  assert.equal(ng.filterNgResponses(posts, new Map([[99, { displayMode: "hide" }]]), "hide"), posts);
  assert.deepEqual(
    Array.from(ng.filterNgResponses(posts, matches, "hide"), (post) => post.index),
    [2, 3],
  );
  assert.deepEqual(
    Array.from(ng.filterNgResponses(posts, matches, "tap-to-reveal"), (post) => post.index),
    [1, 3],
  );
  assert.equal(ng.filterNgResponses(posts, matches, "tap-to-reveal", new Set([2])), posts);
  assert.deepEqual(
    posts.map((post) => post.index),
    [1, 2, 3],
  );
});
test("板内・全体・無効ルールを区別し、別の板へ適用しない", () => {
  const local = ng.createNgRule(draft());
  const global = ng.createNgRule(draft({ scope: "global", boardUrl: null }));
  const inactive = { ...local, enabled: false };
  assert.equal(ng.compileNgRules([local, inactive], `${board}/`).length, 1);
  assert.equal(ng.compileNgRules([local], "https://example.test/other").length, 0);
  assert.equal(ng.compileNgRules([global], "https://example.test/other").length, 1);
});
test("通常文字列は大小を区別し、正規表現は大小を無視する", () => {
  const item = response(1, "synthetic ABC body");
  const text = ng.compileNgRules([ng.createNgRule(draft({ pattern: "abc" }))], board);
  const regex = ng.compileNgRules([ng.createNgRule(draft({ pattern: "a.c", patternKind: "regex" }))], board);
  assert.equal(ng.matchNgResponse(item, text), null);
  assert.equal(ng.matchNgResponse(item, regex).displayMode, "tap-to-reveal");
});
test("ID条件は第2IDにも一致し、複数一致で完全非表示と連鎖を統合する", () => {
  const reveal = ng.createNgRule(draft({ field: "id", pattern: "SECOND", chain: true }));
  const hide = ng.createNgRule(draft({ displayMode: "hide" }));
  const rules = ng.compileNgRules([reveal, hide], board);
  const match = ng.matchNgResponse(response(1, "対象本文"), rules);
  assert.equal(match.displayMode, "hide");
  assert.equal(match.chain, true);
});
test("連鎖は投稿順に過去の安価先だけへ適用し、未来参照を後から遡及しない", () => {
  const rule = ng.createNgRule(draft({ chain: true, displayMode: "hide" }));
  const posts = [
    response(1, "対象"),
    response(2, "返信", [1]),
    response(3, "さらに返信", [2]),
    response(4, "未来参照", [5]),
    response(5, "対象"),
  ];
  const matches = ng.createNgMatchesByIndex(posts, ng.compileNgRules([rule], board));
  assert.deepEqual(Array.from(matches.keys()), [1, 2, 3, 5]);
  assert.equal(matches.get(3).displayMode, "hide");
});
test("スレタイNGはレス本文へ適用せず、タップ解除と連鎖を無効へ正規化する", () => {
  const rule = ng.createNgRule(draft({ field: "title", chain: true }));
  assert.equal(rule.chain, false);
  assert.equal(rule.displayMode, "hide");
  const rules = ng.compileNgRules([rule], board);
  assert.equal(ng.matchesNgThreadTitle("対象のスレッド", rules), true);
  assert.equal(ng.matchNgResponse(response(1, "対象"), rules), null);
});
for (const invalid of [
  { pattern: "" },
  { pattern: "[", patternKind: "regex" },
  { pattern: "a".repeat(1001) },
  { boardUrl: "" },
]) {
  test(`不正なNG入力を保存可能なルールへ変換しない: ${Object.keys(invalid).join(",")}`, () => {
    assert.ok(ng.validateNgRuleDraft(draft(invalid)));
    assert.throws(() => ng.createNgRule(draft(invalid)));
  });
}
test("専用出力を読み戻し、不正形式を拒否し、同じIDの取り込みだけを更新する", () => {
  const rule = ng.createNgRule(draft());
  const restored = ng.parseNgRulesExport(ng.serializeNgRules([rule]));
  assert.equal(restored[0].pattern, "対象");
  assert.throws(() => ng.parseNgRulesExport('{"format":"other","version":1,"rules":[]}'));
  const next = { ...rule, pattern: "変更" };
  const merged = ng.mergeNgRules([rule], [next]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].pattern, "変更");
});
