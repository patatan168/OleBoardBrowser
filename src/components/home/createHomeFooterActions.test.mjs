/** ホームの階層・履歴表示・設定によるフッター操作の違いを検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { createHomeFooterActions } from "./createHomeFooterActions.ts";

function options(overrides = {}) {
  return {
    threadListView: "board",
    historyRefreshing: false,
    refreshHistoryFromFooter() {},
    interactionSettings: {
      threadListFooterActions: ["history", "search", "refresh", "create"],
      threadListFooterActionWeights: { search: 2 },
      boardListFooterActions: ["boardHistory", "boardRefresh"],
      boardListFooterActionWeights: { boardRefresh: 3 },
    },
    board: { name: "板", url: "https://example.com/board/" },
    closeHistory() {},
    openHistory() {},
    toggleSearch() {},
    searchVisible: false,
    refreshing: false,
    refreshThreads() {},
    loading: false,
    setComposerVisible() {},
    boardListView: "source",
    activeSource: { id: "source" },
    refreshBoards() {},
    ...overrides,
  };
}

test("板の通常表示では設定順に操作を並べ、幅とコールバックを保持する", () => {
  let composerVisible = false;
  const input = options({
    setComposerVisible: (visible) => {
      composerVisible = visible;
    },
  });
  const { threadListFooterActions: actions, boardListFooterActions } = createHomeFooterActions(input);
  assert.equal(boardListFooterActions, null);
  assert.deepEqual(
    actions.map((action) => action.key),
    ["history", "search", "refresh", "create"],
  );
  assert.equal(actions[0].onPress, input.openHistory);
  assert.equal(actions[1].weight, 2);
  assert.equal(actions[2].onPress, input.refreshThreads);
  actions[3].onPress();
  assert.equal(composerVisible, true);
});

test("履歴表示では検索と作成を除外し、更新は履歴の処理へ切り替える", () => {
  const input = options({ threadListView: "history", historyRefreshing: true });
  const { threadListFooterActions: actions } = createHomeFooterActions(input);
  assert.deepEqual(
    actions.map((action) => action.key),
    ["history", "refresh"],
  );
  assert.equal(actions[0].onPress, input.closeHistory);
  assert.equal(actions[0].active, true);
  assert.equal(actions[1].onPress, input.refreshHistoryFromFooter);
  assert.equal(actions[1].disabled, true);
  assert.equal(actions[1].label, "更新中…");
});

test("設定に更新がなくても履歴更新は両階層で一つだけ補完する", () => {
  for (const board of [null, options().board]) {
    const input = options({ board, threadListView: "history" });
    input.interactionSettings.threadListFooterActions = ["search"];
    input.interactionSettings.boardListFooterActions = [];
    const result = createHomeFooterActions(input);
    const actions = result.threadListFooterActions ?? result.boardListFooterActions;
    assert.equal(actions.length, 1);
    assert.equal(actions[0].onPress, input.refreshHistoryFromFooter);
  }
});

test("お気に入り板表示と掲示板未選択では板更新を出さない", () => {
  for (const overrides of [{ boardListView: "favorites" }, { activeSource: null }]) {
    const { boardListFooterActions: actions } = createHomeFooterActions(options({ board: null, ...overrides }));
    assert.deepEqual(
      actions.map((action) => action.key),
      ["boardHistory"],
    );
  }
});

test("板一覧の読み込み中は板更新を無効にし、幅設定を維持する", () => {
  const input = options({ board: null, loading: true });
  const { boardListFooterActions: actions } = createHomeFooterActions(input);
  assert.equal(actions[1].disabled, true);
  assert.equal(actions[1].weight, 3);
  assert.equal(actions[1].onPress, input.refreshBoards);
});

test("板未選択の履歴表示でも履歴更新を重複させず、戻り先を板一覧にする", () => {
  const input = options({ board: null, threadListView: "history" });
  const { boardListFooterActions: actions } = createHomeFooterActions(input);
  assert.deepEqual(
    actions.map((action) => action.key),
    ["boardHistory", "boardRefresh"],
  );
  assert.equal(actions[0].label, "板一覧");
  assert.equal(actions[0].onPress, input.closeHistory);
  assert.equal(actions[1].onPress, input.refreshHistoryFromFooter);
  assert.equal(actions[1].weight, 3);
});
