/** ホームから分離する遷移・診断・履歴・戻る操作の入出力と寿命を確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import * as boardDisplay from "../../functions/board/boardDisplay.ts";
import { createSerialTaskQueue } from "../../functions/common/serialTaskQueue.ts";
import { createResponsePostTest } from "../../functions/thread/responsePostTest.ts";

const plain = (v) => JSON.parse(JSON.stringify(v));
/** Reactと端末境界を置き換え、実際の操作関数を呼ぶ。 */
function fixture(name, initial = {}, external = {}) {
  const state = { ...initial },
    calls = [],
    refs = [],
    effects = [];
  let cursor = 0;
  const deps = new Proxy(state, {
    get(target, key) {
      if (key in target) return target[key];
      if (key.startsWith("set"))
        return (value) => {
          const field = key[3].toLowerCase() + key.slice(4);
          target[field] = typeof value === "function" ? value(target[field]) : value;
          calls.push([key, target[field]]);
        };
      return undefined;
    },
  });
  const hook = loadTypeScriptModule(
    new URL(`./${name}.ts`, import.meta.url),
    {
      react: {
        useCallback: (fn) => fn,
        useEffect: (fn) => effects.push(fn),
        useRef: (v) => (refs[cursor++] ??= { current: v }),
        useState: (v) => {
          const i = cursor++;
          if (!refs[i]) {
            const cell = { value: typeof v === "function" ? v() : v };
            cell.set = (next) => {
              cell.value = typeof next === "function" ? next(cell.value) : next;
            };
            refs[i] = cell;
          }
          return [refs[i].value, refs[i].set];
        },
      },
      ...external,
    },
    { AbortController },
  )[name];
  const render = () => {
    cursor = 0;
    return hook(deps);
  };
  return { state, calls, refs, effects, render };
}

test("戻る操作は設定・検索・板の優先順で処理し、スレッド表示中は子に渡す", () => {
  let listener,
    removed = 0;
  const f = fixture(
    "useHomeBackHandler",
    {
      sources: [{}],
      managerVisible: true,
      searchVisible: true,
      thread: null,
      board: { url: "b" },
      showBoardList: () => f.calls.push(["showBoardList"]),
    },
    {
      "react-native": {
        Platform: { OS: "android" },
        BackHandler: {
          addEventListener: (_, fn) => {
            listener = fn;
            return { remove: () => removed++ };
          },
        },
      },
    },
  );
  for (const expected of ["setManagerVisible", "setSearchVisible"]) {
    f.render();
    const cleanup = f.effects.pop()();
    f.calls.length = 0;
    assert.equal(listener(), true);
    assert.equal(f.calls[0][0], expected);
    cleanup();
  }
  f.state.thread = { url: "a" };
  f.render();
  const threadCleanup = f.effects.pop()();
  f.calls.length = 0;
  assert.equal(listener(), false);
  assert.deepEqual(f.calls, []);
  threadCleanup();
  f.state.thread = null;
  f.render();
  const boardCleanup = f.effects.pop()();
  assert.equal(listener(), true);
  assert.equal(f.calls[0][0], "showBoardList");
  boardCleanup();
  f.state.board = null;
  f.render();
  f.effects.pop()();
  assert.equal(listener(), false);
  assert.equal(removed, 4);
});

test("ソース未設定と処理中のメニューでは戻るを消費し、下のスレッドを閉じない", () => {
  let listener;
  const f = fixture(
    "useHomeBackHandler",
    { sources: [], managerVisible: true, thread: { url: "a" }, closeThread: () => assert.fail("下の画面を閉じた") },
    {
      "react-native": {
        Platform: { OS: "android" },
        BackHandler: {
          addEventListener: (_, fn) => {
            listener = fn;
            return { remove() {} };
          },
        },
      },
    },
  );
  f.render();
  f.effects.pop()();
  assert.equal(listener(), true);
  assert.deepEqual(f.calls, []);
  Object.assign(f.state, { managerVisible: false, threadActionTarget: { url: "a" }, threadActionBusy: true });
  f.render();
  f.effects.pop()();
  assert.equal(listener(), true);
  assert.deepEqual(f.calls, []);
});

test("診断は元スレッドを保持し、一時設定だけを書き換えて媒体を解放する", async () => {
  let cleaned = 0;
  const traces = [];
  const original = { url: "original" };
  const f = fixture(
    "useHomeLayoutTest",
    { thread: original, interactionSettings: { developerMode: true } },
    {
      "@/functions/thread/prepareResponseLayoutTestMedia": {
        prepareResponseLayoutTestMedia: async () => () => cleaned++,
      },
      "@/functions/thread/responseLayoutTestData": {
        DEFAULT_RESPONSE_LAYOUT_TEST_OPTIONS: {},
        RESPONSE_LAYOUT_TEST_BOARD_URL: "test-board",
        createResponseLayoutTestContent: () => ({ entry: { id: "test", title: "test", responseCount: 2 } }),
        createResponseLayoutTestAliases: () => [],
        createResponseLayoutTestNgRules: () => [],
      },
      "@/functions/thread/threadLayoutTrace": { setTestThreadLayoutTraceEnabled: (v) => traces.push(v) },
      "@/functions/thread/responsePostTest": { createResponsePostTest },
    },
  );
  let api = f.render();
  await api.openResponseLayoutTest({ includeMedia: true });
  assert.equal(api.layoutTestReturnThreadRef.current, original);
  assert.equal(f.state.thread.url, "archive://test");
  api = f.render();
  const cleanup = f.effects.pop()();
  await api.updateLayoutTestNgRules([{ id: "ng" }]);
  await api.updateLayoutTestAliases([{ id: "alias" }]);
  await api.updateLayoutTestDisplaySettings({ fontSize: 20 });
  assert.deepEqual(plain(f.state.thread.layoutTest), {
    ngRules: [{ id: "ng" }],
    aliases: [{ id: "alias" }],
    displaySettings: { fontSize: 20 },
  });
  assert.deepEqual(original, { url: "original" });
  cleanup();
  assert.equal(cleaned, 1);
  assert.deepEqual(traces, [true, false]);
  f.state.thread = original;
  await api.updateLayoutTestNgRules([]);
  assert.equal(f.state.thread, original);
});

const historyDeps = (functions) => ({ "@/functions/thread/threadCache": functions });
test("履歴の部分削除は対象だけ除去し、失敗時は保存先の現状を読み戻す", async () => {
  const deleted = [];
  let fail = false;
  const f = fixture(
    "useHomeHistoryActions",
    {
      threadHistory: [{ url: "a" }, { url: "b" }],
      threadHistoryLatestResponseCounts: new Map([
        ["a", 2],
        ["b", 3],
      ]),
    },
    historyDeps({
      deleteSelectedThreadHistory: async (urls) => {
        deleted.push(...urls);
        if (fail) throw Error("delete");
      },
      loadThreadHistory: async () => [{ url: "b" }],
    }),
  );
  await f.render().deleteSelectedThreadHistory(["a"]);
  assert.deepEqual(deleted, ["a"]);
  assert.deepEqual(plain(f.state.threadHistory), [{ url: "b" }]);
  assert.deepEqual(plain([...f.state.threadHistoryLatestResponseCounts]), [["b", 3]]);
  fail = true;
  f.state.threadHistory = [{ url: "a" }, { url: "b" }];
  await assert.rejects(f.render().deleteSelectedThreadHistory(["a"]), /delete/);
  assert.deepEqual(plain(f.state.threadHistory), [{ url: "b" }]);
});
test("全選択でも保存側へ対象URLを渡し、履歴から戻るときは選択を破棄する", async () => {
  const deleted = [];
  const views = [];
  const f = fixture(
    "useHomeHistoryActions",
    {
      threadHistory: [{ url: "a" }, { url: "b" }],
      threadHistoryLatestResponseCounts: new Map(),
      selectedHistoryUrls: new Set(),
      selectThreadListView: (v) => views.push(v),
    },
    historyDeps({ deleteSelectedThreadHistory: async (urls) => deleted.push(...urls) }),
  );
  const api = f.render();
  api.toggleAllHistorySelection();
  assert.equal(f.render().selectedHistoryUrls.size, 2);
  api.toggleAllHistorySelection();
  assert.equal(f.render().selectedHistoryUrls.size, 0);
  api.closeHistory();
  assert.equal(f.render().historySelectionMode, false);
  assert.deepEqual(views, ["board"]);
  await api.deleteSelectedThreadHistory(["a", "b"]);
  assert.deepEqual(deleted, ["a", "b"]);
  assert.equal(f.state.threadHistory.length, 0);
});

/** 通信と保存の境界を記録する遷移テスト。 */
function navigation(initial = {}, external = {}) {
  const requests = [],
    cancelled = [],
    positions = [],
    parsedReads = [];
  const catalog = fixture("useHomeCatalogRequests");
  const catalogRequests = catalog.render();
  const f = fixture(
    "useHomeThreadNavigation",
    {
      thread: null,
      threadHistoryResolved: true,
      threadHistoryByUrl: new Map(),
      initialDatRequestRef: { current: undefined },
      knownBoards: [],
      threads: [],
      board: null,
      query: "",
      searchVisible: false,
      boardResponseSearchBoard: null,
      boardThreadBaselineRef: { current: null },
      layoutTestReturnThreadRef: { current: null },
      dismissError: () => {},
      refreshThreadHistory: async () => true,
      openBoard: async () => {},
      ...initial,
      ...catalogRequests,
    },
    {
      "@/functions/board/boardDisplay": boardDisplay,
      "@/functions/common/navigationCache": { saveThreadListCache: async () => {} },
      "@/functions/dat/fetchDat": { fetchDatUpdate: async () => {} },
      "@/functions/thread/fetchThreads": { fetchThreads: async () => [] },
      "@/functions/thread/initialThreadDatRequest": {
        startInitialThreadDatRequest: (url) => {
          requests.push(url);
          return { url, cancel: () => cancelled.push(url) };
        },
      },
      "@/functions/thread/threadCache": { loadThreadParsedCache: async (url) => parsedReads.push(url) },
      "@/functions/thread/threadDatUpdateCoordinator": { runThreadDatUpdateExclusive: () => {} },
      "@/functions/thread/threadLayoutTrace": { traceThreadLayout: () => {} },
      "@/functions/thread/threadListHistory": { updateThreadListResponseCount: (items) => items },
      "@/functions/thread/threadReadPosition": { loadThreadReadPosition: async (url) => positions.push(url) },
      ...external,
    },
  );
  return { ...f, requests, cancelled, positions, parsedReads };
}

/** 板URLの実際の遷移処理へ、通信を完了しない板一覧取得を渡す。 */
function boardNavigation() {
  const a = { name: "A", url: "https://example.com/a/" };
  const rows = [{ title: "A thread", url: "a-thread" }];
  const f = navigation({ board: a, threads: rows, query: "検索語", searchVisible: true });
  f.state.openBoard = async (next) => {
    f.state.board = next;
    f.state.threads = [{ title: next.name }];
    f.state.query = "";
  };
  const open = (name) => f.render().openBulletinBoardUrl({ type: "board", boardUrl: `https://example.com/${name}/` });
  return { ...f, a, rows, open };
}

test("板URLから戻ると直前の板・一覧・検索語を復元し、次は板一覧へ戻る", () => {
  const f = boardNavigation();
  f.open("b");
  assert.equal(f.state.searchVisible, false, "移動先の戻る操作を元の検索欄が先に消費しない");
  f.render().goBackToBoard();
  assert.equal(f.state.board, f.a);
  assert.equal(f.state.threads, f.rows);
  assert.equal(f.state.query, "検索語");
  assert.equal(f.state.searchVisible, true);
  assert.equal(f.state.boardThreadBaselineRef.current.threads, f.rows);
  f.render().goBackToBoard();
  assert.equal(f.state.board, null);
});

test("板URLの戻り先は新しい5件を残し、戻る操作を新しい履歴へ追加しない", () => {
  const f = boardNavigation();
  for (const name of ["b", "c", "d", "e", "f", "g"]) f.open(name);
  for (const name of ["f", "e", "d", "c", "b"]) {
    f.render().goBackToBoard();
    assert.equal(f.state.board.url, `https://example.com/${name}/`);
  }
  f.render().goBackToBoard();
  assert.equal(f.state.board, null, "6件前のAは保持しない");
});

test("戻った板とスレッドを順に開き直し、新しく選ぶと進む履歴を破棄する", () => {
  const f = boardNavigation();
  const nextThread = { url: "a-thread", boardUrl: f.a.url, initialResponseNumber: 12 };
  f.render().openOnlineThread(nextThread);
  const firstRequest = f.state.thread.initialDatRequest;
  f.render().closeThread();
  // 画面が閉じた際にホームのeffectが不要になった先読みを中断する。
  firstRequest.cancel();
  f.state.initialDatRequestRef.current = undefined;
  f.state.boardThreadBaselineRef.current = { boardUrl: f.a.url, threads: f.rows };
  f.render().goBackToBoard();
  assert.equal(f.state.board, null);
  assert.equal(f.render().canGoForward, true);
  f.render().goForward();
  assert.equal(f.state.board, f.a);
  assert.equal(f.state.threads, f.rows);
  f.render().goForward();
  assert.equal(f.state.thread.url, nextThread.url);
  assert.notEqual(f.state.thread.initialDatRequest, firstRequest);
  assert.equal(f.state.thread.initialResponseNumber, undefined);
  assert.equal(f.render().canGoForward, false);
  f.render().closeThread();
  f.render().openOnlineThread({ url: "different-thread", boardUrl: f.a.url });
  f.render().goForward();
  assert.equal(f.state.thread.url, "different-thread");
  assert.equal(f.render().canGoForward, false);
});

test("同じ板URLで戻り履歴を増やさず、通常選択と明示的な板切替で履歴を終了する", () => {
  const f = boardNavigation();
  f.open("a");
  f.render().goBackToBoard();
  assert.equal(f.state.board, null);
  f.state.board = f.a;
  f.open("b");
  f.render().openSelectedBoard({ name: "C", url: "https://example.com/c/" });
  f.render().goBackToBoard();
  assert.equal(f.state.board, null);
  f.state.board = f.a;
  f.open("b");
  f.render().showBoardList();
  f.state.board = { name: "D", url: "https://example.com/d/" };
  f.render().goBackToBoard();
  assert.equal(f.state.board, null);
});

test("板URLから戻った後は、開いた先の遅いスレ一覧が復元元を上書きしない", async () => {
  const f = boardNavigation();
  let resolve;
  let signal;
  const gate = new Promise((done) => {
    resolve = done;
  });
  const g = navigation(
    { board: f.a, threads: f.rows, query: "検索語" },
    {
      "@/functions/thread/fetchThreads": {
        fetchThreads: (_url, requestSignal) => {
          signal = requestSignal;
          return gate;
        },
      },
    },
  );
  g.render().openBulletinBoardUrl({
    type: "thread",
    boardUrl: "https://example.com/b/",
    threadUrl: "b-thread",
    threadKey: "1",
  });
  g.render().closeThread();
  g.render().goBackToBoard();
  assert.equal(signal.aborted, true);
  resolve([{ key: "1", title: "late B" }]);
  await gate;
  await Promise.resolve();
  assert.equal(g.state.board, f.a);
  assert.equal(g.state.threads, f.rows);
  assert.equal(g.state.loading, false);
});

/** 別の板や同じ板にあるスレッドへのリンクを作る。 */
function threadLink(boardUrl, key) {
  return { type: "thread", boardUrl, threadUrl: `${boardUrl}thread/${key}/`, threadKey: String(key) };
}

test("スレッド内リンクから戻るとリンク元と元の板一覧の検索状態が復元される", async () => {
  const { a, rows } = boardNavigation();
  const link = threadLink("https://example.com/b/", 2);
  let resolve;
  let signal;
  const loaded = new Promise((done) => {
    resolve = done;
  });
  const f = navigation(
    {
      board: a,
      threads: rows,
      query: "検索語",
      searchVisible: true,
      boardThreadBaselineRef: { current: { boardUrl: a.url, threads: rows } },
    },
    {
      "@/functions/thread/fetchThreads": {
        fetchThreads: (_url, requestSignal) => {
          signal = requestSignal;
          return loaded;
        },
      },
    },
  );
  const original = { url: "a-thread", boardUrl: a.url, initialResponseNumber: 12, initialHighlightQuery: "レス検索" };
  f.render().openOnlineThread(original);
  assert.equal(f.state.threadPresentationReady, false);
  f.state.threadPresentationReady = true;
  const originalRequest = f.state.thread.initialDatRequest;
  f.render().openBulletinBoardUrl(link);
  assert.equal(f.state.threadPresentationReady, true);
  assert.equal(f.state.thread.url, link.threadUrl);
  f.render().closeThread();
  assert.equal(f.state.thread?.url, original.url);
  assert.equal(f.state.threadPresentationReady, true);
  assert.equal(f.state.thread.initialResponseNumber, undefined);
  assert.equal(f.state.thread.initialHighlightQuery, undefined);
  assert.notEqual(f.state.thread.initialDatRequest, originalRequest);
  assert.equal(signal.aborted, true);
  resolve([{ key: link.threadKey, title: "late B" }]);
  await loaded;
  assert.equal(f.state.board, a);
  assert.equal(f.state.threads, rows);
  assert.equal(f.state.query, "検索語");
  assert.equal(f.state.searchVisible, true);
  f.render().closeThread();
  assert.equal(f.state.threadPresentationReady, false);
  assert.equal(f.state.thread, null);
  f.render().goBackToBoard();
  assert.equal(f.state.board, null);
});

test("スレッド内リンクは直近5件を順に戻れ、進むと同じ経路を再び戻れる", () => {
  const boardUrl = "https://example.com/a/";
  const links = Array.from({ length: 8 }, (_, index) => threadLink(boardUrl, index));
  const f = navigation();
  f.render().openOnlineThread({ url: links[0].threadUrl, boardUrl });
  for (const link of links.slice(1)) f.render().openBulletinBoardUrl(link);
  for (const link of links.slice(2, -1).reverse()) {
    f.render().closeThread();
    assert.equal(f.state.thread?.url, link.threadUrl);
  }
  f.render().goForward();
  assert.equal(f.state.thread?.url, links[3].threadUrl);
  f.render().closeThread();
  assert.equal(f.state.thread?.url, links[2].threadUrl);
  f.render().closeThread();
  assert.equal(f.state.thread, null);
});

test("板一覧を経由した新しい閲覧には前のリンク履歴を引き継がない", () => {
  const f = navigation();
  const a = threadLink("https://example.com/a/", 1);
  const b = threadLink("https://example.com/b/", 2);
  f.render().openOnlineThread({ url: a.threadUrl, boardUrl: a.boardUrl });
  f.render().openBulletinBoardUrl(b);
  f.render().showBoardList();
  f.render().openOnlineThread({ url: b.threadUrl, boardUrl: b.boardUrl });
  f.render().closeThread();
  assert.equal(f.state.thread, null);
});

test("同じスレッドの初回要求を再利用し、別スレッドへの切替では前の要求を中止する", () => {
  const f = navigation();
  f.render().openOnlineThread({ url: "a" });
  const request = f.state.thread.initialDatRequest;
  f.render().openOnlineThread({ url: "a" });
  assert.equal(f.state.thread.initialDatRequest, request);
  assert.deepEqual(f.requests, ["a"]);
  assert.deepEqual(f.cancelled, []);
  f.render().openOnlineThread({ url: "b" });
  assert.deepEqual(f.requests, ["a", "b"]);
  assert.deepEqual(f.cancelled, ["a"]);
  assert.deepEqual(f.positions, ["a", "a", "b"]);
  assert.equal(f.state.threadPresentationReady, false);
});
test("キャッシュありと履歴未解決では先行取得を始めず、保存済みDATはオフラインで開く", () => {
  for (const initial of [
    { threadHistoryResolved: false },
    { threadHistoryByUrl: new Map([["a", { hasCache: true }]]) },
  ]) {
    const f = navigation(initial);
    f.render().openOnlineThread({ url: "a" });
    assert.deepEqual(f.requests, []);
    assert.deepEqual(f.parsedReads, initial.threadHistoryByUrl ? ["a"] : []);
  }
  const f = navigation();
  const content = { entry: { id: "saved", title: "saved", responseCount: 8 } };
  f.render().openArchivedThread(content);
  assert.equal(f.state.archiveMode, null);
  assert.equal(f.state.thread.archivedContent, content);
  assert.equal(f.state.thread.url, "archive://saved");
  assert.deepEqual(f.requests, []);
  f.render().closeThread();
  assert.equal(f.state.thread, null);
  assert.equal(f.state.archiveMode, "return");
});
test("一覧取得だけの中断は履歴更新を保ち、ホームの破棄時に履歴も中断する", () => {
  const catalog = fixture("useHomeCatalogRequests");
  const requests = catalog.render();
  const source = requests.sourceRequest.start();
  const board = requests.boardRequest.start();
  const history = requests.historyRequest.start();

  requests.cancelCatalogLoads();
  assert.equal(source.signal.aborted, true);
  assert.equal(board.signal.aborted, true);
  assert.equal(history.signal.aborted, false);
  assert.equal(source.isCurrent(), false);
  assert.equal(board.isCurrent(), false);

  const nextBoard = requests.boardRequest.start();
  board.finish();
  catalog.effects[0]()();
  assert.equal(nextBoard.signal.aborted, true);
  assert.equal(history.signal.aborted, true);
});

test("受信済みの結果に付随する通知を許可し、次の取得開始で無効にする", () => {
  const { boardRequest } = fixture("useHomeCatalogRequests").render();
  const request = boardRequest.start();
  request.finish();
  assert.equal(request.isCurrent(), true);
  boardRequest.start();
  assert.equal(request.isCurrent(), false);
});

test("診断スレッドを閉じると元スレッドと開発者設定へ戻り、通常遷移では取得を中止する", () => {
  const original = { url: "original" };
  const f = navigation({
    thread: { url: "test", layoutTest: {} },
    layoutTestReturnThreadRef: { current: original },
  });
  const source = f.state.sourceRequest.start();
  const board = f.state.boardRequest.start();
  f.render().closeThread();
  assert.equal(f.state.thread, original);
  assert.equal(f.state.layoutTestReturnThreadRef.current, null);
  assert.equal(f.state.managerInitialSection, "developer");
  assert.equal(f.state.managerVisible, true);
  f.render().showBoardList();
  assert.equal(source.signal.aborted, true);
  assert.equal(board.signal.aborted, true);
  assert.equal(f.state.thread, null);
  assert.equal(f.state.board, null);
  assert.equal(f.state.query, "");
});
test("横断検索の該当レス番号と検索条件を開くスレッドへ渡す", () => {
  const f = navigation({ boardResponseSearchBoard: { url: "board" } });
  f.render().openBoardResponseSearchResult({ thread: { url: "a" }, response: { index: 12 } }, "query", true, true);
  assert.equal(f.state.boardResponseSearchVisible, false);
  assert.equal(f.state.thread.initialResponseNumber, 12);
  assert.equal(f.state.thread.initialHighlightQuery, "query");
  assert.equal(f.state.thread.initialHighlightOrMode, true);
  assert.equal(f.state.thread.initialHighlightRegexMode, true);
});

/** 遅い起動読込とユーザー操作の競合を制御する。 */
function startup({ source = [], top = false, beforeSave = () => {} } = {}) {
  let resolveSource, resolveMode, resolveView;
  const opened = [],
    writes = [],
    errors = [];
  const f = fixture(
    "useHomeStartup",
    {
      refreshThreadHistory: async () => true,
      favoriteBoardsQueue: { reload: async () => {} },
      openSource: async (value) => opened.push(value),
      reportError: (...args) => errors.push(args),
    },
    {
      "@/functions/board/favoriteBoards": { loadFavoriteBoardsAsTop: async () => top },
      "@/functions/source/sourceStorage": {
        loadSources: () =>
          new Promise((r) => {
            resolveSource = r;
          }),
        saveSources: async (value) => value,
      },
      "@/functions/common/snapshotSettingsQueue": snapshot,
      "@/functions/common/serialTaskQueue": { createSerialTaskQueue },
      "@/functions/thread/threadListPreferences": {
        loadThreadSortMode: () =>
          new Promise((r) => {
            resolveMode = r;
          }),
        loadThreadListView: () =>
          new Promise((r) => {
            resolveView = r;
          }),
        saveThreadSortMode: async (value) => {
          beforeSave();
          writes.push(["sort", value]);
        },
        saveThreadListView: async (value) => {
          beforeSave();
          writes.push(["view", value]);
        },
      },
    },
  );
  const api = f.render(),
    cleanup = f.effects.pop()();
  return {
    ...f,
    api,
    cleanup,
    opened,
    writes,
    errors,
    finish: async () => {
      await new Promise(setImmediate);
      resolveSource(source);
      resolveMode("default");
      resolveView("board");
      await new Promise(setImmediate);
    },
  };
}

import * as snapshot from "../../functions/common/snapshotSettingsQueue.ts";

test("起動時にソースがなければ設定、TOP指定ならお気に入り、通常ならソースを開く", async () => {
  for (const options of [{ source: [] }, { source: [{ id: "a" }], top: true }, { source: [{ id: "b" }] }]) {
    const f = startup(options);
    await f.finish();
    if (!options.source.length) assert.equal(f.state.managerVisible, true);
    else if (options.top) {
      assert.equal(f.state.boardListView, "favorites");
      assert.deepEqual(f.opened, []);
    } else assert.deepEqual(f.opened, options.source);
  }
});
test("起動読み込み中の表示形式・並び順変更を古い保存値で上書きしない", async () => {
  const f = startup();
  f.api.updateThreadSortMode("newest");
  f.api.updateThreadSortMode("momentum");
  f.api.selectThreadListView("history");
  await f.finish();
  assert.equal(f.render().threadSortMode, "momentum");
  assert.equal(f.render().threadListView, "history");
  assert.deepEqual(
    f.writes.filter((x) => x[0] === "sort"),
    [
      ["sort", "newest"],
      ["sort", "momentum"],
    ],
  );
});
test("一覧設定の保存失敗を通知し、現在の表示と次の保存操作を維持する", async () => {
  let failed = true;
  const f = startup({
    beforeSave: () => {
      if (failed) throw new Error("disk");
    },
  });
  await f.finish();
  f.api.updateThreadSortMode("momentum");
  f.api.selectThreadListView("history");
  await new Promise(setImmediate);
  assert.deepEqual(
    f.errors.map(([title]) => title).sort(),
    ["一覧表示を保存できませんでした", "並び順を保存できませんでした"].sort(),
  );
  assert.equal(f.render().threadSortMode, "momentum");
  assert.equal(f.render().threadListView, "history");
  failed = false;
  f.api.updateThreadSortMode("newest");
  f.api.selectThreadListView("board");
  await new Promise(setImmediate);
  assert.deepEqual(f.writes, [
    ["sort", "newest"],
    ["view", "board"],
  ]);
});

test("起動中の設定復元やアンマウント後には古いソースへの画面遷移を実行しない", async () => {
  for (const invalidate of [(f) => f.api.invalidateStartupSelection(), (f) => f.cleanup()]) {
    const f = startup({ source: [{ id: "a" }] });
    invalidate(f);
    await f.finish();
    assert.deepEqual(f.opened, []);
    assert.equal(f.state.managerVisible, undefined);
  }
});

test("設定復元した並び順は保存済みとして反映し、古い起動読込で上書きしない", async () => {
  const f = startup();
  f.api.updateThreadSortMode("newest");
  await f.api.waitForThreadSortSaves();
  assert.deepEqual(f.writes, [["sort", "newest"]]);
  f.api.applyThreadSortMode("momentum");
  await f.finish();
  assert.equal(f.render().threadSortMode, "momentum");
  assert.deepEqual(f.writes, [["sort", "newest"]]);
});

test("本文のスレッドURLから指定レスへ開き、遅い板一覧取得で指定・初回要求を消さない", async () => {
  let resolveThreads;
  const f = navigation(
    {},
    {
      "@/functions/thread/fetchThreads": {
        fetchThreads: () =>
          new Promise((resolve) => {
            resolveThreads = resolve;
          }),
      },
    },
  );
  const destination = {
    type: "thread",
    boardUrl: "board/",
    threadUrl: "linked",
    threadKey: "key",
    initialResponseNumber: 234,
  };
  f.render().openBulletinBoardUrl(destination);
  assert.equal(f.state.thread.initialResponseNumber, 234);
  const request = f.state.thread.initialDatRequest;
  const navigationKey = f.state.thread.navigationKey;
  assert.ok(navigationKey);
  resolveThreads([{ key: "key", title: "取得したタイトル", url: "linked", responseCount: 500 }]);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(f.state.thread.title, "取得したタイトル");
  assert.equal(f.state.thread.initialResponseNumber, 234);
  assert.equal(f.state.thread.initialDatRequest, request);
  assert.equal(f.state.thread.navigationKey, navigationKey);
  f.render().openBulletinBoardUrl(destination);
  assert.notEqual(f.state.thread.navigationKey, navigationKey);
  assert.equal(f.state.thread.initialResponseNumber, 234);
  assert.equal(f.state.thread.initialDatRequest, request);
  assert.deepEqual(f.requests, ["linked"]);
  f.render().closeThread();
  assert.equal(f.state.thread, null, "同じスレッド内のレス指定は戻り先を増やさない");
});

test("レス指定のないリンクは通常の閲覧位置復元を使い、板一覧の遅延結果で別スレッドを置き換えない", async () => {
  let resolveThreads;
  const f = navigation(
    {},
    {
      "@/functions/thread/fetchThreads": {
        fetchThreads: () =>
          new Promise((resolve) => {
            resolveThreads = resolve;
          }),
      },
    },
  );
  f.render().openBulletinBoardUrl({ type: "thread", boardUrl: "board/", threadUrl: "linked", threadKey: "key" });
  assert.equal(f.state.thread.initialResponseNumber, undefined);
  assert.equal(f.state.thread.navigationKey, undefined);
  f.render().openOnlineThread({ url: "other" });
  resolveThreads([{ key: "key", title: "遅れて取得したタイトル", url: "linked", responseCount: 500 }]);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(f.state.thread.url, "other");
});

test("ホームの設定は指定項目を開き、通常メニューから開き直すとレス由来の初期値を破棄する", () => {
  const { render } = fixture("useHomeDialogs");
  for (const [open, section] of [
    ["openBoardSettings", "identities"],
    ["openWordMarkerSettings", "wordMarkers"],
    ["openSettings", null],
  ]) {
    render().setMenuVisible(true);
    render()[open]();
    const state = render();
    assert.equal(state.menuVisible, false);
    assert.equal(state.managerVisible, true);
    assert.equal(state.managerInitialSection, section);
  }
  const seed = { boardUrl: "https://example.test/board/" };
  render().openNgSettingsWithSeed(seed);
  assert.equal(render().ngRuleSeed, seed);
  render().openNgSettings();
  assert.equal(render().ngRuleSeed, null);
  render().openAliasSettingsForResponse(seed);
  assert.equal(render().responseAliasSeed, seed);
  render().openAliasSettings();
  assert.equal(render().responseAliasSeed, null);
});

test("板名の絞り込みはスレッド一覧と分離し、戻る・進むをまたいで復元する", () => {
  const f = boardNavigation();
  Object.assign(f.state, { board: null, query: "検索語", searchVisible: true, searchOrMode: true });
  f.render().openSelectedBoard(f.a);
  assert.equal(f.state.searchVisible, false);
  assert.equal(f.state.query, "");
  f.state.searchOrMode = false;
  f.render().goBackToBoard();
  assert.equal(f.state.searchVisible, true);
  assert.equal(f.state.query, "検索語");
  assert.equal(f.state.searchOrMode, true);
  f.render().goForward();
  assert.equal(f.state.board, f.a);
  assert.equal(f.state.searchVisible, false);
  f.render().goBackToBoard();
  assert.equal(f.state.query, "検索語");
});

test("DAT一覧へ戻った後もメニューから開くときは通常表示に戻す", () => {
  const { render } = fixture("useHomeDialogs");
  render().setArchiveMode("return");
  assert.equal(render().archiveVisible, true);
  render().setArchiveMode(null);
  assert.equal(render().archiveVisible, false);
  render().openArchives();
  assert.equal(render().archiveMode, "open");
});
