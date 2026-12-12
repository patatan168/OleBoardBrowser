/** 一覧の状態とユーザー設定から、ホーム画面のフッター操作を構成する。 */

import type { BoardListView } from "@/components/home/homeScreenTypes";
import type { Board } from "@/functions/board/fetchBoards";
import type { InteractionSettings } from "@/functions/settings/interactionSettings";
import type { BbsSource } from "@/functions/source/sourceStorage";
import type { ThreadListView } from "@/functions/thread/threadListPreferences";
import { createFooterActions, type FooterActionContent } from "../navigation/createFooterActions.ts";

type HomeFooterOptions = {
  threadListView: ThreadListView;
  historyRefreshing: boolean;
  refreshHistoryFromFooter: () => void;
  interactionSettings: InteractionSettings;
  board: Board | null;
  closeHistory: () => void;
  openHistory: () => void;
  toggleSearch: () => void;
  searchVisible: boolean;
  refreshing: boolean;
  refreshThreads: () => void;
  loading: boolean;
  setComposerVisible: (visible: boolean) => void;
  boardListView: BoardListView;
  activeSource: BbsSource | null;
  refreshBoards: () => void;
};

/**
 * 履歴表示に必要な更新操作を、設定順から外れているときだけ補う。
 * @param order 設定された表示順。
 * @param refresh 更新操作のキー。
 * @returns 更新操作を含む表示順。
 */
function ensureHistoryRefresh<Action extends string>(order: readonly Action[], refresh: Action): readonly Action[] {
  return order.includes(refresh) ? order : [...order, refresh];
}

/**
 * ホームの表示階層と履歴の状態に応じたフッター操作を組み立てる。
 * @param options ホームの表示状態、フッター設定、各操作の実行先。
 * @returns 現在の階層に対応する操作一覧。非表示の階層はnull。
 */
export function createHomeFooterActions({
  threadListView,
  historyRefreshing,
  refreshHistoryFromFooter,
  interactionSettings,
  board,
  closeHistory,
  openHistory,
  toggleSearch,
  searchVisible,
  refreshing,
  refreshThreads,
  loading,
  setComposerVisible,
  boardListView,
  activeSource,
  refreshBoards,
}: HomeFooterOptions) {
  const isHistoryListView = threadListView === "history";
  const historyRefreshAction: FooterActionContent = {
    label: historyRefreshing ? "更新中…" : "履歴更新",
    icon: "refresh",
    onPress: refreshHistoryFromFooter,
    disabled: historyRefreshing,
  };
  const historyAction: FooterActionContent = {
    label: isHistoryListView ? (board ? "現在の板" : "板一覧") : "閲覧履歴",
    icon: "history",
    onPress: isHistoryListView ? closeHistory : openHistory,
    active: isHistoryListView,
  };
  const threadListOrder = interactionSettings.threadListFooterActions;
  const boardListOrder = interactionSettings.boardListFooterActions;
  const threadListFooterActions = board
    ? createFooterActions(
        isHistoryListView ? ensureHistoryRefresh(threadListOrder, "refresh") : threadListOrder,
        interactionSettings.threadListFooterActionWeights,
        (action) => {
          switch (action) {
            case "history":
              return historyAction;
            case "search":
              return isHistoryListView
                ? undefined
                : { label: "検索", icon: "search", onPress: toggleSearch, active: searchVisible };
            case "refresh":
              return isHistoryListView
                ? historyRefreshAction
                : {
                    label: refreshing ? "更新中…" : "スレッド更新",
                    icon: "refresh",
                    onPress: refreshThreads,
                    disabled: loading || refreshing,
                  };
            case "create":
              return isHistoryListView
                ? undefined
                : {
                    label: "スレッド作成",
                    icon: "create",
                    onPress: () => setComposerVisible(true),
                    primary: true,
                  };
          }
        },
      )
    : null;
  const boardListFooterActions = !board
    ? createFooterActions(
        isHistoryListView ? ensureHistoryRefresh(boardListOrder, "boardRefresh") : boardListOrder,
        interactionSettings.boardListFooterActionWeights,
        (action) => {
          switch (action) {
            case "boardHistory":
              return historyAction;
            case "boardRefresh":
              if (isHistoryListView) return historyRefreshAction;
              if (boardListView !== "source" || !activeSource) return undefined;
              return {
                label: refreshing ? "更新中…" : "板更新",
                icon: "refresh",
                onPress: refreshBoards,
                disabled: loading || refreshing,
              };
          }
        },
      )
    : null;

  return { threadListFooterActions, boardListFooterActions };
}
