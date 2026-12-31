/** 板を切り替えた場合と、検索だけを中止した場合の結果の扱いを確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { componentFixture } from "../../../scripts/helpers/componentFixture.mjs";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import * as searchQuery from "../../functions/common/searchQuery.ts";

function setup() {
  const fixture = componentFixture();
  const calls = [];
  const { useBoardResponseSearch } = loadTypeScriptModule(
    new URL("./useBoardResponseSearch.ts", import.meta.url),
    {
      react: { ...fixture.react, useLayoutEffect: fixture.react.useEffect },
      "react-native": { Keyboard: { dismiss() {} } },
      "@/functions/common/searchQuery": searchQuery,
      "@/functions/thread/boardResponseSearch": {
        getBoardResponseSearchHighlightQuery: (query) => query,
        searchBoardResponses: (options) => {
          const pending = Promise.withResolvers();
          calls.push({ ...options, ...pending });
          return pending.promise;
        },
      },
    },
    { AbortController, clearTimeout, setTimeout },
  );
  const renderSearch = (boardUrl) => useBoardResponseSearch(true, boardUrl, [{ url: `${boardUrl}/thread` }]);
  return { calls, render: (boardUrl) => fixture.render(renderSearch, boardUrl) };
}

test("開始連打を抑え、板切替後は古い進捗と完了結果を反映しない", async () => {
  const { calls, render } = setup();
  render("old").setQuery("古い板");
  const former = render("old");
  const oldSearch = former.startSearch();
  await former.startSearch();
  assert.equal(calls.length, 1);
  const oldRun = calls[0];
  assert.equal(oldRun.threads[0].url, "old/thread");

  assert.equal(render("new").query, "");
  assert.equal(oldRun.signal.aborted, true);
  render("new").setQuery("新しい板");
  const newSearch = render("new").startSearch();
  oldRun.onMatches([{}]);
  oldRun.onProgress({ completedThreadCount: 3, totalThreadCount: 3 });
  oldRun.resolve({ results: [{}], cancelled: true });
  await oldSearch;
  assert.equal(render("new").runMatchCount, 0);
  assert.equal(render("new").progress.totalThreadCount, 1);
  assert.equal(render("new").resultSnapshot.items.length, 0);

  const items = [{ thread: { url: "new/thread" }, response: { index: 8 } }];
  calls[1].resolve({ results: items });
  await newSearch;
  assert.equal(render("new").resultSnapshot.items, items);
});

test("中止は部分結果を残し、想定外の失敗後も同じ検索を再実行できる", async () => {
  const { calls, render } = setup();
  render("board").setQuery("検索語");
  const search = render("board").startSearch();
  render("board").cancelSearch();
  assert.equal(calls[0].signal.aborted, true);
  assert.equal(render("board").message, "検索を中止しています…");
  const items = [{}];
  calls[0].resolve({ results: items, cancelled: true });
  await search;
  assert.equal(render("board").resultSnapshot.items, items);
  assert.match(render("board").message, /完了した範囲の結果/);

  const failure = render("board").startSearch();
  calls[1].reject(Error("unexpected"));
  await failure;
  assert.equal(render("board").searchDisabled, false);
  assert.match(render("board").message, /完了できませんでした/);
  const retry = render("board").startSearch();
  calls[2].resolve({ results: [] });
  await retry;
  assert.equal(render("board").searched, true);
  assert.equal(render("board").resultSnapshot.items.length, 0);
});

test("検索完了を待たず今回の一致レスを開け、再検索では前回分を混ぜない", async () => {
  const { calls, render } = setup();
  render("board").setQuery("本文");
  const first = render("board").startSearch();
  const item = { thread: { url: "board/thread" }, response: { index: 4 } };
  calls[0].onMatches([item]);
  const running = render("board");
  assert.equal(running.searching, true);
  assert.equal(running.resultSnapshot.items[0], item);
  assert.equal(running.resultSnapshot.highlightQuery, "本文");
  assert.equal(running.showingPreviousResults, false);
  calls[0].resolve({ results: [item] });
  await first;
  const next = render("board").startSearch();
  assert.equal(render("board").showingPreviousResults, true);
  const newer = { ...item, response: { index: 7 } };
  calls[1].onMatches([newer]);
  assert.equal(render("board").resultSnapshot.items[0], newer);
  assert.equal(render("board").resultSnapshot.items.length, 1);
  calls[1].resolve({ results: [newer] });
  await next;
});
