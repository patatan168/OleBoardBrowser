/** 履歴更新の板別照合・通信上限・部分失敗の扱いを確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { fetchThreadHistoryResponseCounts } from "./threadHistoryRefresh.ts";

test("大量の履歴更新でも板URLの走査は履歴件数に比例して繰り返さない", async () => {
  let reads = 0;
  const threads = Array.from({ length: 1000 }, (_, i) => ({
    key: String(i),
    title: "測定",
    responseCount: 1000,
    get url() {
      reads += 1;
      return `https://example.com/test/read.cgi/board/${i}/`;
    },
  }));
  const entries = Array.from({ length: 100 }, (_, i) => ({
    ...createHistoryEntry(`https://example.com/test/read.cgi/board/${999 - i}/`, "https://example.com/board/"),
    responseCount: i % 2 ? 1000 : 1001,
  }));
  const result = await fetchThreadHistoryResponseCounts(entries, new AbortController().signal, async () => ({
    threads,
    responseLimit: 1000,
  }));
  assert.equal(result.requestedBoardCount, 1);
  assert.equal(result.failedBoardCount, 0);
  assert.equal(result.latestResponseCounts.size, entries.length);
  assert.deepEqual(
    result.endStates.map((entry) => entry.ended),
    entries.map((entry) => entry.responseCount > 1000),
  );
  assert.ok(reads < threads.length * 3, `URL読取数=${reads}`);
});

function createHistoryEntry(url, boardUrl) {
  return {
    url,
    boardUrl,
    title: url,
    responseCount: 1,
    lastOpenedAt: 1,
    hasCache: false,
    cacheTextLength: 0,
    ended: false,
  };
}

test("板ごとに一度だけ取得し、履歴にあるスレッドの現在レス数だけを返す", async () => {
  const entries = [
    createHistoryEntry("https://example.com/thread/1", "https://example.com/board-a/"),
    createHistoryEntry("https://example.com/thread/2", "https://example.com/board-a/"),
    createHistoryEntry("https://example.com/thread/3", "https://example.com/board-b/"),
  ];
  const requestedBoards = [];
  const result = await fetchThreadHistoryResponseCounts(entries, new AbortController().signal, async (boardUrl) => {
    requestedBoards.push(boardUrl);
    return {
      responseLimit: null,
      threads: boardUrl.endsWith("board-a/")
        ? [
            { key: "1", title: "1", responseCount: 5, url: "https://example.com/thread/1" },
            { key: "other", title: "other", responseCount: 9, url: "https://example.com/thread/other" },
          ]
        : [{ key: "3", title: "3", responseCount: 8, url: "https://example.com/thread/3" }],
    };
  });

  assert.deepEqual(requestedBoards.sort(), ["https://example.com/board-a/", "https://example.com/board-b/"]);
  assert.deepEqual(
    [...result.latestResponseCounts],
    [
      ["https://example.com/thread/1", 5],
      ["https://example.com/thread/3", 8],
    ],
  );
  assert.equal(result.failedBoardCount, 0);
  assert.deepEqual(result.endStates, [
    { url: "https://example.com/thread/1", ended: false },
    { url: "https://example.com/thread/2", ended: true },
    { url: "https://example.com/thread/3", ended: false },
  ]);
});

test("一部の板が失敗しても成功した板の結果を返し、同時取得を4件までに抑える", async () => {
  const entries = Array.from({ length: 7 }, (_, index) =>
    createHistoryEntry(`https://example.com/thread/${index}`, `https://example.com/board-${index}/`),
  );
  let activeRequests = 0;
  let maxActiveRequests = 0;
  const result = await fetchThreadHistoryResponseCounts(entries, new AbortController().signal, async (boardUrl) => {
    activeRequests += 1;
    maxActiveRequests = Math.max(maxActiveRequests, activeRequests);
    await new Promise((resolve) => setTimeout(resolve, 0));
    activeRequests -= 1;
    if (boardUrl.endsWith("board-2/")) throw new Error("取得失敗");
    const index = Number(boardUrl.match(/board-(\d+)/)?.[1]);
    return {
      responseLimit: null,
      threads: [{ key: String(index), title: String(index), responseCount: index + 10, url: entries[index].url }],
    };
  });

  assert.equal(maxActiveRequests, 4);
  assert.equal(result.failedBoardCount, 1);
  assert.equal(result.latestResponseCounts.size, 6);
});

test("終了済み履歴しかない板は更新通信を行わない", async () => {
  const endedEntry = {
    ...createHistoryEntry("https://example.com/thread/1", "https://example.com/board/"),
    ended: true,
  };
  let requestCount = 0;
  const result = await fetchThreadHistoryResponseCounts([endedEntry], new AbortController().signal, async () => {
    requestCount += 1;
    return { responseLimit: null, threads: [] };
  });

  assert.equal(requestCount, 0);
  assert.equal(result.requestedBoardCount, 0);
  assert.equal(result.latestResponseCounts.size, 0);
});

test("通常の閲覧URLとDAT URLが指す同じスレッドを終了判定と最新レス数で一致させる", async () => {
  const entry = createHistoryEntry("https://example.com/board/dat/123.dat", "https://example.com/board/");
  const result = await fetchThreadHistoryResponseCounts([entry], new AbortController().signal, async () => ({
    responseLimit: null,
    threads: [{ key: "123", title: "123", responseCount: 8, url: "https://example.com/test/read.cgi/board/123/" }],
  }));

  assert.deepEqual([...result.latestResponseCounts], [[entry.url, 8]]);
  assert.deepEqual(result.endStates, [{ url: entry.url, ended: false }]);
});

test("履歴更新を中断したら進行中の応答を捨て、未着手の板を取得しない", async () => {
  const entries = Array.from({ length: 7 }, (_, i) => createHistoryEntry(`thread-${i}`, `board-${i}`));
  const controller = new AbortController();
  const pending = Promise.withResolvers();
  const requestedBoards = [];
  const fetchCatalog = async (boardUrl) => {
    requestedBoards.push(boardUrl);
    return pending.promise;
  };
  const update = fetchThreadHistoryResponseCounts(entries, controller.signal, fetchCatalog);
  controller.abort();
  pending.resolve({ responseLimit: null, threads: [] });
  await assert.rejects(update, { name: "AbortError" });
  assert.deepEqual(requestedBoards, ["board-0", "board-1", "board-2", "board-3"]);
  await assert.rejects(fetchThreadHistoryResponseCounts(entries, controller.signal, fetchCatalog), {
    name: "AbortError",
  });
  assert.equal(requestedBoards.length, 4);
});
