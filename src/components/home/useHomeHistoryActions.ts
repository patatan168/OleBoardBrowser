/** 閲覧履歴の表示・選択・削除と更新結果の反映を担当する。 */

import type { Dispatch, SetStateAction } from "react";
import { useCallback, useState } from "react";
import type { OpenedThread } from "@/components/home/homeScreenTypes";
import {
  deleteSelectedThreadHistory as deleteStoredHistorySelection,
  loadThreadHistory,
  type ThreadHistoryEntry,
} from "@/functions/thread/threadCache";
import type { ThreadListView } from "@/functions/thread/threadListPreferences";

type Dependencies = {
  setMenuVisible: Dispatch<SetStateAction<boolean>>;
  setSearchVisible: Dispatch<SetStateAction<boolean>>;
  setQuery: Dispatch<SetStateAction<string>>;
  selectThreadListView: (nextView: ThreadListView) => void;
  refreshThreadHistory: () => Promise<boolean>;
  refreshThreadHistoryResponseCounts: () => Promise<number>;
  reportError: (summary: string, detail: string) => void;
  openOnlineThread: (nextThread: OpenedThread) => void;
  threadHistory: ThreadHistoryEntry[];
  setThreadHistory: Dispatch<SetStateAction<ThreadHistoryEntry[]>>;
  setThreadHistoryLatestResponseCounts: Dispatch<SetStateAction<Map<string, number>>>;
};
/** 閲覧履歴の表示・選択・削除と更新結果の反映を担当する。 */
export function useHomeHistoryActions({
  setMenuVisible,
  setSearchVisible,
  setQuery,
  selectThreadListView,
  refreshThreadHistory,
  refreshThreadHistoryResponseCounts,
  reportError,
  openOnlineThread,
  threadHistory,
  setThreadHistory,
  setThreadHistoryLatestResponseCounts,
}: Dependencies) {
  const [historySelectionMode, setHistorySelectionMode] = useState(false);

  const [selectedHistoryUrls, setSelectedHistoryUrls] = useState<ReadonlySet<string>>(() => new Set());

  const [historyRefreshing, setHistoryRefreshing] = useState(false);
  /** どのホーム階層からでも、共通の閲覧履歴モードへ切り替える。 */
  const openHistory = () => {
    setMenuVisible(false);
    setSearchVisible(false);
    setQuery("");
    setHistorySelectionMode(false);
    setSelectedHistoryUrls(new Set());
    selectThreadListView("history");
    void refreshThreadHistory().then((loaded) => {
      if (!loaded) reportError("閲覧履歴を読み込めませんでした", "端末に保存した閲覧履歴を確認できませんでした");
    });
  };

  /** 閲覧履歴へ入る前から保持している板またはトップ一覧へ戻る。 */
  const closeHistory = useCallback(() => {
    setHistorySelectionMode(false);
    setSelectedHistoryUrls(new Set());
    selectThreadListView("board");
  }, [selectThreadListView]);

  /** フッター操作から閲覧履歴を更新し、連打による並行更新を抑止する。 */
  const refreshHistoryFromFooter = async () => {
    if (historyRefreshing) return;
    setHistoryRefreshing(true);
    try {
      await refreshThreadHistoryResponseCounts();
    } catch (reason) {
      reportError(
        "閲覧履歴を更新できませんでした",
        reason instanceof Error ? reason.message : "通信状態を確認してもう一度お試しください",
      );
    } finally {
      setHistoryRefreshing(false);
    }
  };

  /** 履歴に保存された板URLを使ってスレッドを再表示する。 */
  const openHistoryThread = (entry: ThreadHistoryEntry) => {
    openOnlineThread({
      key: entry.url,
      title: entry.title,
      responseCount: entry.responseCount,
      url: entry.url,
      boardUrl: entry.boardUrl,
    });
  };

  /** 選択した閲覧履歴と関連DATキャッシュを削除し、全選択時は一括消去する。 */
  const deleteSelectedThreadHistory = async (urls: readonly string[]) => {
    const targets = new Set(urls);
    if (targets.size === 0) return;
    try {
      await deleteStoredHistorySelection(urls);
    } catch (reason) {
      const remainingHistory = await loadThreadHistory().catch(() => threadHistory);
      setThreadHistory(remainingHistory);
      throw reason;
    }
    setThreadHistory((current) => current.filter((entry) => !targets.has(entry.url)));
    setThreadHistoryLatestResponseCounts((current) => {
      const next = new Map(current);
      for (const url of targets) next.delete(url);
      return next;
    });
  };

  /** 閲覧履歴の選択状態を切り替える。 */
  const toggleHistorySelection = (url: string) => {
    setSelectedHistoryUrls((current) => {
      const next = new Set(current);
      if (next.has(url)) next.delete(url);
      else next.add(url);
      return next;
    });
  };

  /** 表示中の閲覧履歴を全選択し、全件選択済みなら解除する。 */
  const toggleAllHistorySelection = () => {
    setSelectedHistoryUrls((current) =>
      threadHistory.length > 0 && threadHistory.every((entry) => current.has(entry.url))
        ? new Set()
        : new Set(threadHistory.map((entry) => entry.url)),
    );
  };

  /** 閲覧履歴の選択モードを終了して選択を破棄する。 */
  const cancelHistorySelection = useCallback(() => {
    setHistorySelectionMode(false);
    setSelectedHistoryUrls(new Set());
  }, []);
  return {
    historySelectionMode,
    setHistorySelectionMode,
    selectedHistoryUrls,
    historyRefreshing,
    openHistory,
    closeHistory,
    refreshHistoryFromFooter,
    openHistoryThread,
    deleteSelectedThreadHistory,
    toggleHistorySelection,
    toggleAllHistorySelection,
    cancelHistorySelection,
  };
}
