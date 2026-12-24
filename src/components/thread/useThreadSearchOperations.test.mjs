/** 検索操作を実行し、復元予約とキーボード通知の順序を検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import * as searchQuery from "../../functions/common/searchQuery.ts";
import * as searchPosition from "../../functions/thread/threadSearchPosition.ts";

function fixture({ platform = "android", searchVisible = false } = {}) {
  const effects = [];
  const timers = new Map();
  let sequence = 0;
  let keyboardHide;
  let interrupted = 0;
  const paused = [];
  const input = {
    url: "thread",
    query: "",
    searchFilters: [],
    searchRegexMode: false,
    searchVisible,
    getLastBodyVisibleResponseNumber: () => 14,
    invalidateScrollbarScroll() {},
  };
  for (const name of ["searchOpened", "searchRestorePending", "searchResultStartPending", "rawSearchActive"])
    input[`${name}Ref`] = { current: false };
  for (const name of [
    "searchReturnPosition",
    "searchAnchorRequestId",
    "searchRestoreCompletionTimer",
    "searchRestoreKeyboardTimer",
    "positionedSearchResultIdentity",
  ])
    input[`${name}Ref`] = { current: null };
  for (const name of ["searchAnchorRequestSequence", "searchAnchorMinimumViewportRevision"])
    input[`${name}Ref`] = { current: 0 };
  Object.assign(input, {
    listRef: {
      current: {
        getScrollAnchor: () => ({ itemKey: "12", index: 0, offsetWithinItem: 7, offset: 1007 }),
        getViewportRevision: () => 3,
        interruptAnchorRequest: () => interrupted++,
      },
    },
    searchInputRef: { current: { isFocused: () => true } },
    displayedDatRef: { current: [{ index: 12 }] },
    urlRef: { current: "thread" },
    lastVisibleResponseRef: { current: 14 },
    firstVisibleResponseRef: { current: 12 },
    scrollOffsetRef: { current: 1007 },
    listViewportHeightRef: { current: 700 },
    viewportWidthRef: { current: 400 },
    postedResponseDispatchRef: { current: (event) => paused.push(event.paused) },
  });
  for (const name of [
    "Query",
    "SearchFilters",
    "SearchRestoreViewportReady",
    "SearchAnchorRequestId",
    "SearchOrMode",
    "SearchRegexMode",
  ]) {
    input[`set${name}`] = (value) => {
      input[name[0].toLowerCase() + name.slice(1)] = value;
    };
  }
  const setTimer = (callback) => {
    timers.set(++sequence, callback);
    return sequence;
  };
  const clearTimer = (ref) => {
    timers.delete(ref.current);
    ref.current = null;
  };
  const { useThreadSearchOperations: executeHook } = loadTypeScriptModule(
    new URL("./useThreadSearchOperations.ts", import.meta.url),
    {
      react: { useCallback: (callback) => callback, useEffect: (effect) => effects.push(effect) },
      "react-native": {
        Keyboard: {
          dismiss() {},
          isVisible: () => true,
          addListener: (_, callback) => {
            keyboardHide = callback;
            return {
              remove() {
                keyboardHide = null;
              },
            };
          },
        },
        Platform: { OS: platform },
      },
      "@/functions/common/searchQuery": searchQuery,
      "@/functions/thread/threadSearchPosition": searchPosition,
      "@/functions/thread/threadLayoutTrace": { traceThreadLayout() {} },
      "./threadScreenTiming": {
        clearTimer,
        SEARCH_RESTORE_KEYBOARD_FALLBACK_DELAY: 500,
        SEARCH_RESTORE_VIEWPORT_SETTLE_DELAY: 120,
      },
    },
    {
      setTimeout: setTimer,
      clearTimeout: (id) => timers.delete(id),
      requestAnimationFrame: setTimer,
      cancelAnimationFrame: (id) => timers.delete(id),
    },
  );
  const actions = executeHook(input, input.getLastBodyVisibleResponseNumber, input.invalidateScrollbarScroll);
  const cleanups = effects.map((effect) => effect());
  return {
    input,
    actions,
    paused,
    timers,
    interrupted: () => interrupted,
    hideKeyboard: () => keyboardHide(),
    flushTimers() {
      const callbacks = [...timers.values()];
      timers.clear();
      for (const callback of callbacks) callback();
    },
    cleanup() {
      for (const cleanup of cleanups) cleanup?.();
    },
  };
}

test("検索語を続けて変えても開始位置を保ち、解除時は同じレス内位置を復元予約する", () => {
  const { actions, input, paused, cleanup } = fixture();
  actions.updateSearchQuery("first");
  const saved = input.searchReturnPositionRef.current;
  assert.equal(saved.position.responseNumber, 12);
  assert.equal(saved.position.offsetWithinResponse, 7);
  actions.updateSearchQuery("second");
  assert.equal(input.searchReturnPositionRef.current, saved);
  actions.updateSearchQuery("");
  assert.equal(input.searchRestorePendingRef.current, true);
  assert.equal(input.searchAnchorRequestIdRef.current, 1);
  assert.equal(input.searchAnchorMinimumViewportRevisionRef.current, 3);
  assert.deepEqual(paused, [true, true]);
  cleanup();
});

test("明示移動で破棄すると復元予約・先頭予約・末尾移動の検索ロックを解放する", () => {
  const { actions, input, paused, interrupted, cleanup } = fixture();
  actions.updateSearchQuery("first");
  actions.updateSearchQuery("");
  actions.discardSearchReturnPosition();
  assert.equal(input.searchReturnPositionRef.current, null);
  assert.equal(input.searchRestorePendingRef.current, false);
  assert.equal(input.searchAnchorRequestIdRef.current, null);
  assert.equal(input.searchResultStartPendingRef.current, false);
  assert.equal(interrupted(), 1);
  assert.equal(paused.at(-1), false);
  cleanup();
});

test("検索欄表示中のスクロール中断は復帰位置を残してアンカー要求だけを解除できる", () => {
  const { actions, input, interrupted, cleanup } = fixture();
  actions.updateSearchQuery("first");
  const saved = input.searchReturnPositionRef.current;
  actions.issueSearchAnchorRequest(true);

  actions.cancelSearchAnchorRequest();

  assert.equal(input.searchReturnPositionRef.current, saved);
  assert.equal(input.searchAnchorRequestIdRef.current, null);
  assert.equal(interrupted(), 1);
  cleanup();
});

test("キーボード通知前は待機し、通知後の予約を通過してから復元を許可する", () => {
  const { actions, input, timers, hideKeyboard, flushTimers, cleanup } = fixture();
  actions.updateSearchQuery("first");
  actions.prepareSearchRestoreViewport();
  actions.updateSearchQuery("");
  actions.issueSearchAnchorRequest(true);
  assert.equal(input.searchRestoreViewportReady, false);
  assert.equal(input.searchAnchorMinimumViewportRevisionRef.current, 4);
  hideKeyboard();
  assert.equal(timers.size, 1);
  flushTimers();
  assert.equal(input.searchRestoreViewportReady, true);
  cleanup();
});

test("復元待ちに新しい検索を開始すると古いアンカーとキーボード待機を取り消す", () => {
  const { actions, input, timers, interrupted, cleanup } = fixture();
  actions.updateSearchQuery("first");
  actions.prepareSearchRestoreViewport();
  actions.updateSearchQuery("");
  actions.updateSearchQuery("new");
  assert.equal(timers.size, 0);
  assert.equal(input.searchRestorePendingRef.current, false);
  assert.equal(input.searchAnchorRequestIdRef.current, null);
  assert.equal(interrupted(), 1);
  cleanup();
});

test("復元不要の検索解除では保存位置を残さない", () => {
  const { actions, input, cleanup } = fixture();
  actions.updateSearchQuery("first");
  actions.updateSearchQuery("", false);
  assert.equal(input.searchReturnPositionRef.current, null);
  assert.equal(input.searchRestorePendingRef.current, false);
  cleanup();
});

test("語なしでフィルターを選ぶと検索を開始し、閉じると選択と検索位置を戻す", () => {
  const { actions, input } = fixture();
  actions.toggleSearchFilter("返信");
  assert.deepEqual([...input.searchFilters], ["返信"]);
  assert.equal(input.rawSearchActiveRef.current, true);
  assert.equal(input.searchResultStartPendingRef.current, true);
  actions.clearSearchConditions();
  assert.equal(input.searchFilters.length, 0);
  assert.equal(input.rawSearchActiveRef.current, false);
  assert.equal(input.searchRestorePendingRef.current, true);
});

test("検索を開くとAndroidはネイティブの自動フォーカスに任せ、ほかの環境では次フレームに一度だけ要求する", () => {
  for (const platform of ["android", "ios", "web"]) {
    const { input, flushTimers, cleanup } = fixture({ platform, searchVisible: true });
    let focused = 0;
    input.searchInputRef.current.focus = () => focused++;
    flushTimers();
    assert.equal(focused, platform === "android" ? 0 : 1);
    cleanup();
  }
});
