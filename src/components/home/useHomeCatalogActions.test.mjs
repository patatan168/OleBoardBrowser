/** 実際の一覧取得操作を実行し、遅延応答・中断・保存済みデータへの復帰を確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import * as soundPolicy from "../../functions/board/boardUpdateSoundPolicy.ts";
import * as boardUrlPolicy from "../../functions/board/boardUrl.ts";
import * as endDetection from "../../functions/thread/threadEndDetection.ts";
import * as historyIndex from "../../functions/thread/threadHistoryIndex.ts";
import { resolveCatalogRequest } from "./resolveCatalogRequest.ts";

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
function fixture({
  cached = null,
  board = null,
  activeSource = null,
  loadHistory = async () => [],
  saveEndStates = async () => {},
  fetchHistoryCounts = async () => {
    throw new Error("unexpected request");
  },
} = {}) {
  const requests = [];
  const errors = [];
  const saves = [];
  const favoriteNames = [];
  const state = { threads: [], categories: [], threadHistory: [] };
  const input = {
    board,
    activeSource,
    threadHistory: [],
    dismissError() {},
    reportError: (...error) => errors.push(error),
    refreshFavoriteBoardNames: (boards) => favoriteNames.push(boards),
  };
  const react = {
    useCallback: (callback) => callback,
    useEffect() {},
    useState: (initialize) => [initialize()],
  };
  const { useHomeCatalogRequests: createRequests } = loadTypeScriptModule(
    new URL("./useHomeCatalogRequests.ts", import.meta.url),
    { react },
    { AbortController },
  );
  Object.assign(input, createRequests(), { boardThreadBaselineRef: { current: null } });
  for (const name of [
    "BoardListView",
    "ActiveSource",
    "Board",
    "ThreadPresentationReady",
    "Thread",
    "Threads",
    "Loading",
    "Refreshing",
    "Categories",
    "ThreadHistory",
    "ThreadHistoryLatestResponseCounts",
    "ThreadMomentumNow",
    "Query",
  ]) {
    const key = name[0].toLowerCase() + name.slice(1);
    input[`set${name}`] = (value) => {
      state[key] = typeof value === "function" ? value(state[key]) : value;
    };
  }
  const fetch = (url, signal) => {
    const gate = deferred();
    requests.push({ url, signal, ...gate });
    return gate.promise;
  };
  const { useHomeCatalogActions: executeHook } = loadTypeScriptModule(
    new URL("./useHomeCatalogActions.ts", import.meta.url),
    {
      react: { useCallback: (callback) => callback },
      "./resolveCatalogRequest": { resolveCatalogRequest },
      "@/functions/thread/threadHistoryIndex": historyIndex,
      "@/functions/board/boardUrl": boardUrlPolicy,
      "@/functions/board/boardUpdateSound": { notifyNewBoardThreads: async () => {} },
      "@/functions/board/boardUpdateSoundPolicy": soundPolicy,
      "@/functions/board/fetchBoards": { fetchBoards: fetch },
      "@/functions/common/navigationCache": {
        loadBoardMenuCache: async () => cached,
        loadThreadListCache: async () => cached,
        saveBoardMenuCache: async (...value) => saves.push(value),
        saveThreadListCache: async (...value) => saves.push(value),
      },
      "@/functions/thread/fetchThreads": { fetchThreadCatalog: fetch, fetchThreads: fetch },
      "@/functions/thread/threadCache": {
        loadThreadHistory: loadHistory,
        setThreadHistoryEndStates: saveEndStates,
      },
      "@/functions/thread/threadEndDetection": endDetection,
      "@/functions/thread/threadHistoryRefresh": {
        fetchThreadHistoryResponseCounts: fetchHistoryCounts,
      },
    },
    { AbortController, Error },
  );
  return { actions: executeHook(input), input, state, requests, errors, saves, favoriteNames };
}

test("板一覧の更新で保存済みのお気に入りにも新しい正式名を反映する", async () => {
  const f = fixture({ activeSource: { menuUrl: "menu" } });
  const renamed = { name: "新しい板名", url: "https://example.invalid/board/" };
  const refresh = f.actions.refreshBoards();
  f.requests[0].resolve([{ name: "カテゴリ", boards: [renamed] }]);
  await refresh;
  assert.deepEqual(JSON.parse(JSON.stringify(f.favoriteNames)), [[renamed]]);
  assert.equal(f.saves.length, 1);
});

test("一覧の初回取得を更新が引き継いだ場合も読み込み表示を解除する", async () => {
  const source = { id: "a", menuUrl: "menu" };
  const f = fixture({ activeSource: source });
  const first = f.actions.openSource(source);
  const refresh = f.actions.refreshBoards();
  assert.equal(f.requests[0].signal.aborted, true);
  f.requests[1].resolve([{ name: "結果", boards: [] }]);
  await refresh;
  f.requests[0].resolve([]);
  await first;
  assert.equal(f.state.categories[0].name, "結果");
  assert.equal(f.state.loading, false);
  assert.equal(f.state.refreshing, false);
});

test("履歴の再読込が逆順に完了しても、最後に開始した更新結果を保つ", async () => {
  const oldLoad = deferred();
  const newLoad = deferred();
  const loads = [oldLoad, newLoad];
  const f = fixture({ loadHistory: () => loads.shift().promise });
  const oldRefresh = f.actions.refreshThreadHistoryResponseCounts();
  const observedOldRefresh = assert.rejects(oldRefresh, /中断/u);
  const newRefresh = f.actions.refreshThreadHistoryResponseCounts();
  newLoad.resolve([]);
  assert.equal(await newRefresh, 0);
  oldLoad.resolve([{ url: "deleted" }]);
  await observedOldRefresh;
  assert.deepEqual(f.state.threadHistory, []);
});

test("終了状態の保存中に削除した履歴を更新完了時に復活させない", async () => {
  const startedSaving = deferred();
  const saving = deferred();
  const removed = { url: "removed", ended: false };
  const retained = { url: "retained", ended: false };
  const f = fixture({
    loadHistory: async () => [removed, retained],
    saveEndStates: () => {
      startedSaving.resolve();
      return saving.promise;
    },
    fetchHistoryCounts: async () => ({
      endStates: [removed, retained].map(({ url }) => ({ url, ended: true })),
      latestResponseCounts: new Map(),
      requestedBoardCount: 1,
      failedBoardCount: 0,
    }),
  });
  const updating = f.actions.refreshThreadHistoryResponseCounts();
  await startedSaving.promise;
  f.input.setThreadHistory((current) => current.filter((entry) => entry !== removed));
  saving.resolve();
  assert.equal(await updating, 0);
  assert.equal(f.state.threadHistory.length, 1);
  assert.equal(f.state.threadHistory[0].url, retained.url);
  assert.equal(f.state.threadHistory[0].ended, true);
});

test("板Aの遅い応答は、後から選択した板Bの表示や保存結果を上書きしない", async () => {
  const { actions, state, requests, saves, errors } = fixture();
  const a = actions.openBoard({ name: "A", url: "A" });
  const b = actions.openBoard({ name: "B", url: "B" });
  assert.equal(requests[0].signal.aborted, true);
  requests[1].resolve([{ title: "B thread" }]);
  await b;
  requests[0].resolve([{ title: "A thread" }]);
  await a;
  assert.equal(state.board.url, "B");
  assert.equal(state.threads[0].title, "B thread");
  assert.equal(saves.length, 1);
  assert.equal(saves[0][0], "B");
  assert.deepEqual(errors, []);
  assert.equal(state.loading, false);
});

test("板一覧は通信成功時にすぐ表示し、後着のキャッシュで上書きしない", async () => {
  const cache = deferred();
  const f = fixture({ cached: cache.promise });
  const opened = f.actions.openSource({ id: "A", menuUrl: "A" });
  const latest = [{ name: "最新", boards: [] }];
  f.requests[0].resolve(latest);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(f.state.categories, latest);
  assert.equal(f.state.loading, false);
  cache.resolve({ data: [] });
  await opened;
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(f.state.categories, latest);
});

test("通信が先に完了したらキャッシュを待たずに一覧を開き、遅れた旧一覧を無視する", async () => {
  const cache = deferred();
  const f = fixture({ cached: cache.promise });
  const opened = f.actions.openBoard({ name: "A", url: "A" });
  const latest = [{ title: "最新" }];
  f.requests[0].resolve(latest);
  await opened;
  assert.equal(f.state.loading, false);
  assert.equal(f.state.threads, latest);
  cache.resolve({ data: [{ title: "古い一覧" }] });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(f.state.threads, latest);
  assert.equal(f.input.boardThreadBaselineRef.current.threads, latest);
});

test("保存済みの一覧と同じ順序・内容なら配列を保ち、レス数や順序の変更は反映する", async () => {
  const data = [
    { key: "1", title: "一", responseCount: 10, url: "a" },
    { key: "2", title: "二", responseCount: 20, url: "b" },
  ];
  for (const [next, reuse] of [
    [data.map((item) => ({ ...item })), true],
    [[data[1], data[0]], false],
    [[{ ...data[0], responseCount: 11 }, data[1]], false],
    [[{ ...data[0], title: "変更" }, data[1]], false],
    [[{ ...data[0], url: "c" }, data[1]], false],
  ]) {
    const f = fixture({ cached: { data } });
    const opened = f.actions.openBoard({ name: "A", url: "A" });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(f.state.threads, data);
    assert.equal(f.state.loading, false);
    f.requests[0].resolve(next);
    await opened;
    assert.equal(f.state.threads, reuse ? data : next);
  }
});

test("通信失敗後もキャッシュの読み込みを待ち、別の板へ移動したらエラーごと破棄する", async () => {
  const cache = deferred();
  const f = fixture({ cached: cache.promise });
  const first = f.actions.openBoard({ name: "A", url: "A" });
  f.requests[0].reject(new Error("offline"));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(f.state.loading, true);
  const second = f.actions.openBoard({ name: "B", url: "B" });
  f.requests[1].resolve([{ title: "B" }]);
  cache.resolve({ data: [{ title: "保存済み" }] });
  await Promise.all([first, second]);
  assert.equal(f.state.threads[0].title, "B");
  assert.deepEqual(f.errors, []);
});

test("取得失敗時は保存済み一覧を保ち、オフライン表示の理由を通知する", async () => {
  const data = [{ title: "cached" }];
  const { actions, state, requests, errors } = fixture({ cached: { data } });
  const request = actions.openBoard({ name: "A", url: "A" });
  requests[0].reject(new Error("offline"));
  await request;
  assert.equal(state.threads, data);
  assert.equal(state.loading, false);
  assert.equal(errors[0][0], "板に接続できませんでした。\n保存済みの一覧を表示しています");
});

test("掲示板を切り替えると進行中の板取得を中断し、旧失敗を新しい画面へ出さない", async () => {
  const { actions, state, requests, errors } = fixture();
  const board = actions.openBoard({ name: "A", url: "A" });
  const source = actions.openSource({ id: "B", menuUrl: "B" });
  assert.equal(requests[0].signal.aborted, true);
  requests[0].reject(new Error("old failure"));
  requests[1].resolve([{ name: "category", boards: [] }]);
  await Promise.all([board, source]);
  assert.equal(state.board, null);
  assert.equal(state.categories[0].name, "category");
  assert.deepEqual(errors, []);
});

test("掲示板の取得中に板を開いても、遅い掲示板応答を反映しない", async () => {
  const { actions, requests, saves, state } = fixture();
  const source = actions.openSource({ id: "A", menuUrl: "A" });
  const board = actions.openBoard({ name: "B", url: "B" });
  requests[1].resolve([{ title: "B thread" }]);
  await board;
  requests[0].resolve([{ name: "old category", boards: [] }]);
  await source;
  assert.equal(requests[0].signal.aborted, true);
  assert.equal(state.categories.length, 0);
  assert.equal(saves.length, 1);
});

test("手動更新中に別の板を開くと、古い更新結果やエラーを表示しない", async () => {
  const { actions, state, requests, errors } = fixture({ board: { name: "A", url: "A" } });
  const refresh = actions.refreshThreads();
  const open = actions.openBoard({ name: "B", url: "B" });
  assert.equal(requests[0].signal.aborted, true);
  requests[1].resolve([{ title: "B" }]);
  await open;
  requests[0].reject(new Error("old refresh"));
  await refresh;
  assert.equal(state.threads[0].title, "B");
  assert.equal(state.refreshing, false);
  assert.deepEqual(errors, []);
});

test("掲示板の更新完了で一覧を保存し、読込中表示を解除する", async () => {
  const { actions, state, requests, saves } = fixture({ activeSource: { menuUrl: "menu" } });
  const refresh = actions.refreshBoards();
  assert.equal(state.refreshing, true);
  const categories = [{ name: "new", boards: [] }];
  requests[0].resolve(categories);
  await refresh;
  assert.equal(state.categories, categories);
  assert.equal(state.refreshing, false);
  assert.equal(saves[0][0], "menu");
});

for (const kind of ["board", "source"]) {
  for (const cached of [false, true]) {
    test(`${kind}の接続失敗を短く伝え、保存済み一覧の有無も区別する（cache=${cached}）`, async () => {
      const data = kind === "board" ? [{ title: "saved thread" }] : [{ name: "saved category", boards: [] }];
      const f = fixture({ cached: cached ? { data } : null });
      const pending =
        kind === "board"
          ? f.actions.openBoard({ name: "A", url: "https://example.invalid/a/" })
          : f.actions.openSource({ id: "A", menuUrl: "https://example.invalid/menu" });
      f.requests[0].reject(new Error("取得に失敗しました (HTTP 503): internal detail"));
      await pending;
      const target = kind === "board" ? "板" : "掲示板";
      const saved = kind === "board" ? "一覧" : "板一覧";
      assert.equal(
        f.errors[0][0],
        `${target}に接続できませんでした${cached ? `。\n保存済みの${saved}を表示しています` : ""}`,
      );
      assert.match(f.errors[0][1], /HTTP 503/);
      assert.equal(f.state.loading, false);
      const shown = kind === "board" ? f.state.threads : f.state.categories;
      if (cached) assert.equal(shown, data);
      else assert.equal(shown.length, 0);
    });
  }
  test(`${kind}の更新失敗でも既存一覧を残し、接続できないことを伝える`, async () => {
    const f = fixture({ board: { url: "A" }, activeSource: { menuUrl: "menu" } });
    const existing = [{ title: "keep", boards: [] }];
    f.state.threads = existing;
    f.state.categories = existing;
    const pending = kind === "board" ? f.actions.refreshThreads() : f.actions.refreshBoards();
    f.requests[0].reject(new Error("HTTP 503"));
    await pending;
    assert.equal(f.errors[0][0], `${kind === "board" ? "板" : "掲示板"}に接続できませんでした`);
    assert.equal(kind === "board" ? f.state.threads : f.state.categories, existing);
    assert.equal(f.state.refreshing, false);
  });
}

test("HTTP板を開くとHTTPSを先に試し、成功した板URLを画面と一覧キャッシュに渡す", async () => {
  const board = { name: "板", url: "http://example.test/board/" };
  for (const secure of [true, false]) {
    const f = fixture();
    const opened = f.actions.openBoard(board);
    assert.equal(f.requests[0].url, "https://example.test/board/");
    if (!secure) {
      f.requests[0].reject(Error("接続できません"));
      await Promise.resolve();
      assert.equal(f.requests[1].url, board.url);
    }
    const request = f.requests.at(-1);
    request.resolve([]);
    await opened;
    assert.equal(f.state.board.url, request.url);
    assert.equal(f.saves[0][0], request.url);
    assert.equal(f.requests.length, secure ? 1 : 2);
  }
});

test("手動更新でも一覧が同じなら再利用し、レス数が変われば新着判定の基準と一緒に更新する", async () => {
  const f = fixture({ board: { name: "A", url: "A" } });
  const original = [{ key: "1", title: "一", responseCount: 10, url: "a" }];
  f.input.setThreads(original);
  for (const responseCount of [10, 11]) {
    const threads = [{ ...original[0], responseCount }];
    const refresh = f.actions.refreshThreads();
    f.requests.at(-1).resolve({ threads, responseLimit: null });
    await refresh;
    assert.equal(f.state.threads, responseCount === 10 ? original : threads);
    assert.equal(f.input.boardThreadBaselineRef.current.threads, threads);
    assert.deepEqual(f.errors, []);
  }
});
