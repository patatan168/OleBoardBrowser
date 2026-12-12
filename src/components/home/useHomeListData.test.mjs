/** ホームのNG・検索・並べ替えを適用し、表示が同じ条件で入力列を再利用することを確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { componentFixture } from "../../../scripts/helpers/componentFixture.mjs";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import * as boardDisplay from "../../functions/board/boardDisplay.ts";
import * as boardListItems from "../../functions/board/boardListItems.ts";
import * as filter from "../../functions/common/filterArrayPreservingIdentity.ts";
import * as search from "../../functions/common/searchQuery.ts";
import * as creation from "../../functions/thread/threadCreationOrder.ts";
import * as momentum from "../../functions/thread/threadMomentum.ts";

function fixture() {
  const react = componentFixture();
  const backgroundDat = loadProjectModule(
    new URL("../../functions/backgroundDat/backgroundDatPolicy.ts", import.meta.url),
  );
  const backgroundDatMatches = [];
  const boardSearches = [];
  const momentumSorts = [];
  const ng = loadProjectModule(new URL("../../functions/ng/ngRuleApplication.ts", import.meta.url));
  const { useHomeListData } = loadTypeScriptModule(new URL("./useHomeListData.ts", import.meta.url), {
    react: react.react,
    "@/functions/board/boardDisplay": boardDisplay,
    "@/functions/board/boardListItems": {
      ...boardListItems,
      filterBoardListItems: (...args) => {
        boardSearches.push(true);
        return boardListItems.filterBoardListItems(...args);
      },
    },
    "@/functions/backgroundDat/backgroundDatPolicy": {
      ...backgroundDat,
      createBackgroundDatTitleMatcher: (rules) => {
        const matches = backgroundDat.createBackgroundDatTitleMatcher(rules);
        backgroundDatMatches.push([]);
        const checked = backgroundDatMatches.at(-1);
        return (title) => {
          checked.push(title);
          return matches(title);
        };
      },
    },
    "@/functions/common/filterArrayPreservingIdentity": filter,
    "@/functions/common/searchQuery": search,
    "@/functions/ng/ngRuleApplication": ng,
    "@/functions/thread/threadCreationOrder": creation,
    "@/functions/thread/threadMomentum": {
      ...momentum,
      sortThreadsByMomentum: (...args) => {
        momentumSorts.push(true);
        return momentum.sortThreadsByMomentum(...args);
      },
    },
  });
  const threads = [
    { key: "100", title: "共有 alpha", responseCount: 10, url: "https://example.test/board/100" },
    { key: "200", title: "共有 beta", responseCount: 20, url: "https://example.test/board/200" },
  ];
  const props = {
    query: "",
    searchOrMode: false,
    categories: [],
    board: { name: "板", url: "https://example.test/board" },
    threads,
    ngRules: [],
    threadSortMode: "default",
    threadSortDirection: "descending",
    threadMomentumNow: 2e12,
    backgroundDatSettings: {},
    favoriteBoards: [],
    threadHistory: [],
    thread: null,
    cachedBoardOptions: [],
    boardResponseSearchVisible: false,
  };
  const render = (changes = {}) => react.render(useHomeListData, { ...props, ...changes });
  return {
    ng: loadProjectModule(new URL("../../functions/ng/ngRules.ts", import.meta.url)),
    props,
    render: (changes) => render(changes).filteredThreads,
    renderSearchCandidates: (changes) => render(changes).boardResponseSearchThreads,
    renderBackgroundDatTargets: (changes) => render(changes).backgroundDatTargetThreadUrls,
    renderBoardItems: (changes) => render(changes).filteredBoardItems,
    backgroundDatMatches,
    boardSearches,
    momentumSorts,
  };
}

test("スレッド検索中は板一覧を絞り込まず、板一覧へ戻ると現在の条件を適用する", () => {
  const f = fixture();
  const alpha = { name: "alpha", url: "https://example.test/alpha/" };
  const beta = { name: "beta", url: "https://example.test/beta/" };
  const categories = [{ name: "カテゴリ", boards: [alpha, beta] }];
  assert.equal(f.renderBoardItems({ categories, query: "alpha" }).length, 0);
  assert.deepEqual(f.boardSearches, []);
  const filtered = f.renderBoardItems({ categories, query: "beta", board: null });
  assert.deepEqual(
    filtered.map((item) => item.type),
    ["category", "board"],
  );
  assert.equal(filtered[1].board, beta);
  assert.deepEqual(f.boardSearches, [true]);
});

test("背景取得ルールがない板はタイトル照合せず、検索変更時は同じルールを再利用する", () => {
  const f = fixture();
  assert.equal(f.renderBackgroundDatTargets().size, 0);
  assert.deepEqual(f.backgroundDatMatches, []);

  const backgroundDatSettings = {
    enabled: true,
    boards: [{ boardUrl: f.props.board.url, titleRules: [{ pattern: "alpha", regex: false }] }],
  };
  assert.deepEqual(Array.from(f.renderBackgroundDatTargets({ backgroundDatSettings })), [f.props.threads[0].url]);
  assert.equal(f.renderBackgroundDatTargets({ backgroundDatSettings, query: "beta" }).size, 0);
  assert.deepEqual(f.backgroundDatMatches, [["共有 alpha", "共有 beta", "共有 beta"]]);
});

test("NGなしと全件一致検索は同じスレッド列を返し、部分一致だけを絞る", () => {
  const f = fixture();
  assert.equal(f.render(), f.props.threads);
  assert.equal(f.render({ query: "共有" }), f.props.threads);
  assert.deepEqual(f.render({ query: "ALPHA" }), [f.props.threads[0]]);
});

test("板内レス検索の候補は開いたときに組み立て、一覧の検索語で絞らない", () => {
  const f = fixture();
  const savedThread = {
    boardUrl: "https://example.test/board/",
    hasCache: true,
    title: "保存済み",
    url: "https://example.test/board/300",
    responseCount: 30,
  };
  const changes = { query: "alpha", threadHistory: [savedThread] };
  assert.equal(f.renderSearchCandidates(changes).length, 0);
  const candidates = f.renderSearchCandidates({ ...changes, boardResponseSearchVisible: true });
  assert.deepEqual(
    Array.from(candidates, (thread) => thread.url),
    [...f.props.threads.map((thread) => thread.url), savedThread.url],
  );
});

test("スレタイNGの一致だけを除外し、検索と組み合わせても元データを保持する", () => {
  const f = fixture();
  const rule = (pattern) =>
    f.ng.createNgRule({
      field: "title",
      pattern,
      patternKind: "text",
      scope: "global",
      boardUrl: null,
      displayMode: "hide",
      chain: false,
    });
  assert.equal(f.render({ ngRules: [rule("不一致")] }), f.props.threads);
  assert.deepEqual(f.render({ ngRules: [rule("alpha")], query: "共有" }), [f.props.threads[1]]);
  assert.deepEqual(
    f.props.threads.map((item) => item.key),
    ["100", "200"],
  );
});

test("並べ替えと逆順は入力を変更せず、同じスレッド要素を並べる", () => {
  const f = fixture();
  assert.deepEqual(Array.from(f.render({ threadSortMode: "newest" })), [f.props.threads[1], f.props.threads[0]]);
  assert.deepEqual(Array.from(f.render({ threadSortDirection: "ascending" })), [
    f.props.threads[1],
    f.props.threads[0],
  ]);
  assert.deepEqual(
    f.props.threads.map((item) => item.key),
    ["100", "200"],
  );
});

test("勢い順の検索で並びを再利用し、基準時刻の更新では再計算する", () => {
  const f = fixture();
  const options = { threadSortMode: "momentum", threadSortDirection: "ascending" };
  assert.deepEqual(Array.from(f.render({ ...options, query: "共有" })), f.props.threads);
  assert.equal(f.render({ ...options, query: "beta" })[0], f.props.threads[1]);
  assert.equal(f.momentumSorts.length, 1);
  f.render({ ...options, query: "alpha", threadMomentumNow: f.props.threadMomentumNow + 1000 });
  assert.equal(f.momentumSorts.length, 2);
});
