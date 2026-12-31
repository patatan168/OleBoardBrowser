/** 検索位置復帰の要求ID・ビューポート・手動中断・終了時の待機解除を検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { componentFixture } from "../../../scripts/helpers/componentFixture.mjs";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

const ref = (value) => ({ current: value });
function HookHost({ hook, runtime, core, items }) {
  return hook(runtime, core, items);
}
function EmptyHost() {
  return null;
}
function fixture() {
  const f = componentFixture(),
    timers = new Map(),
    events = [];
  let timerId = 0;
  const runtime = {
    url: "https://example.test/thread/",
    searchRestoreViewportReady: true,
    searchAnchorRequestId: 7,
    searchOrMode: false,
    searchRegexMode: false,
    rawSearchActive: false,
    searchTerms: [],
    searchFilters: [],
    renderedSearchActive: false,
    searchVisible: false,
    refreshing: false,
    viewportWidth: 400,
    viewportHeight: 800,
    initialListPosition: { url: "https://example.test/thread/" },
    listRef: ref({ getScrollAnchor: () => ({ offset: 503 }), recomputeViewableItems: () => events.push("recompute") }),
    searchReturnPositionRef: ref({
      url: "https://example.test/thread/",
      position: { responseNumber: 20, offsetWithinResponse: 7, fallbackOffset: 500 },
      viewportWidth: 400,
      viewportHeight: 800,
    }),
    searchRestorePendingRef: ref(true),
    searchAnchorRequestIdRef: ref(7),
    searchAnchorMinimumViewportRevisionRef: ref(2),
    searchRestoreCompletionTimerRef: ref(null),
    searchResultStartPendingRef: ref(false),
    positionedSearchResultIdentityRef: ref(null),
    listScrollActiveRef: ref(false),
    scrollOffsetRef: ref(500),
    pullUpRevealDistanceRef: ref(0),
    pullUpFooterRecovery: { cancel() {} },
    refreshingRef: ref(false),
    postedResponseEndSessionRef: ref({ session: null }),
    genericContentEndRuntimeRef: ref(null),
    postedResponseSessionRevision: 0,
    pendingLatestJumpRef: ref(false),
    pendingLatestJumpOwnerRef: ref("latest-jump"),
  };
  const clear = (reference) => {
    if (reference.current !== null) timers.delete(reference.current);
    reference.current = null;
  };
  const core = {
    invalidateScrollbarScroll: () => events.push("invalidate"),
    cancelSearchAnchorRequest: () => events.push("cancel"),
    cancelSearchRestoreCompletionTimer: () => clear(runtime.searchRestoreCompletionTimerRef),
    discardSearchReturnPosition: () => {
      events.push("discard");
      runtime.searchRestorePendingRef.current = false;
      runtime.searchReturnPositionRef.current = null;
    },
    updateActivityScrollbarMetrics: () => events.push("metrics"),
    scrollToLatestResponse: () => 0,
    handleListScrollEnd: () => events.push("end"),
  };
  const api = loadProjectModule(
    new URL("./useThreadSearchRestore.ts", import.meta.url),
    {
      react: { ...f.react, useLayoutEffect: f.react.useEffect },
      "./threadScreenTiming": { clearTimer: clear, SEARCH_RESTORE_COMPLETION_FALLBACK_DELAY: 700 },
      "@/functions/thread/threadLayoutTrace": { traceThreadLayout() {} },
    },
    {
      setTimeout: (run) => {
        timers.set(++timerId, run);
        return timerId;
      },
      clearTimeout: (id) => timers.delete(id),
    },
  );
  return {
    runtime,
    events,
    timers,
    render: () =>
      f.render(HookHost, {
        hook: api.useThreadSearchRestore,
        runtime,
        core,
        items: [{ index: 10 }, { index: 20 }, { index: 30 }],
      }),
    unmount: () => f.render(EmptyHost),
  };
}

test("現在の要求とレス内位置だけを復帰し、古い要求の完了を無視する", () => {
  const f = fixture(),
    value = f.render();
  assert.equal(value.searchListAnchorRequest.itemKey, "20");
  assert.equal(value.searchListAnchorRequest.offsetWithinItem, 7);
  assert.equal(value.searchListAnchorRequest.canSettle, true);
  value.handleSearchAnchorSettled(6);
  assert.equal(f.events.length, 0);
  value.handleSearchAnchorSettled(7);
  assert.equal(f.runtime.scrollOffsetRef.current, 503);
  assert.deepEqual(f.events, ["discard", "recompute", "metrics", "end"]);
});

test("検索前と高さが異なる間は確定せず、元のビューポートへ戻ってから終了する", () => {
  const f = fixture();
  f.runtime.viewportHeight = 760;
  let value = f.render();
  assert.equal(value.searchListAnchorRequest.canSettle, false);
  value.handleSearchAnchorSettled(7);
  assert.equal(f.events.length, 0);
  f.runtime.viewportHeight = 800;
  value = f.render();
  value.handleSearchAnchorSettled(7);
  assert.ok(f.events.includes("discard"));
});

test("検索欄表示中の手動移動は位置を捨てず、検索終了後の手動移動は復帰を破棄する", () => {
  const f = fixture();
  f.runtime.searchVisible = true;
  f.render().handleSearchAnchorInterrupted(7, "user");
  assert.deepEqual(f.events, ["cancel"]);
  f.runtime.searchVisible = false;
  f.render().handleSearchAnchorInterrupted(7, "user");
  assert.deepEqual(f.events, ["cancel", "discard"]);
});

test("アンマウント時に復帰待ちを解除し、結果先頭への移動は同じ条件で繰り返さない", () => {
  const f = fixture();
  f.render();
  assert.equal(f.timers.size, 1);
  f.unmount();
  assert.equal(f.timers.size, 0);
  const g = fixture();
  g.runtime.searchTerms = ["match"];
  g.runtime.renderedSearchActive = true;
  g.runtime.rawSearchActive = true;
  g.runtime.searchResultStartPendingRef.current = true;
  g.render();
  assert.equal(g.runtime.scrollOffsetRef.current, 0);
  const calls = g.events.length;
  g.render();
  assert.equal(g.events.length, calls);
});

test("語句がなくても描画中のフィルターが解除されるまで復帰処理を待つ", () => {
  const f = fixture();
  f.runtime.renderedSearchActive = true;
  f.runtime.searchFilters = ["リンク"];
  assert.equal(f.render().searchListAnchorRequest, null);
  f.runtime.renderedSearchActive = false;
  f.runtime.searchFilters = [];
  assert.equal(f.render().searchListAnchorRequest.itemKey, "20");
});
