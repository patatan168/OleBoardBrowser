/** 起動時のソースと一覧設定の読み込み・保存順序を管理する。 */
import { type Dispatch, type SetStateAction, useCallback, useEffect, useRef, useState } from "react";

import type { BoardListView } from "@/components/home/homeScreenTypes";
import { loadFavoriteBoardsAsTop } from "@/functions/board/favoriteBoards";
import { createSerialTaskQueue } from "@/functions/common/serialTaskQueue";
import { createSnapshotSettingsQueue } from "@/functions/common/snapshotSettingsQueue";
import { type BbsSource, loadSources, saveSources } from "@/functions/source/sourceStorage";
import {
  loadThreadListView,
  loadThreadSortMode,
  saveThreadListView,
  saveThreadSortMode,
  type ThreadListView,
  type ThreadSortMode,
} from "@/functions/thread/threadListPreferences";

type Dependencies = {
  refreshThreadHistory: () => Promise<boolean>;
  setThreadHistoryResolved: Dispatch<SetStateAction<boolean>>;
  favoriteBoardsQueue: { reload: () => Promise<void> };
  setLoading: Dispatch<SetStateAction<boolean>>;
  setManagerVisible: Dispatch<SetStateAction<boolean>>;
  setActiveSource: Dispatch<SetStateAction<BbsSource | null>>;
  setBoardListView: Dispatch<SetStateAction<BoardListView>>;
  openSource: (source: BbsSource) => Promise<void>;
  reportError: (summary: string, detail: string) => void;
};
/** 起動時のソースと一覧設定の読み込み・保存順序を管理する。 */
export function useHomeStartup({
  refreshThreadHistory,
  setThreadHistoryResolved,
  favoriteBoardsQueue,
  setLoading,
  setManagerVisible,
  setActiveSource,
  setBoardListView,
  openSource,
  reportError,
}: Dependencies) {
  const [sources, setSources] = useState<BbsSource[]>([]);

  const [sourcesQueue] = useState(() =>
    createSnapshotSettingsQueue<BbsSource[]>([], loadSources, saveSources, setSources),
  );

  const startupRevisionRef = useRef(0);

  const [favoriteBoardsAsTop, setFavoriteBoardsAsTop] = useState(false);

  const [threadSortMode, setThreadSortMode] = useState<ThreadSortMode>("default");

  const [threadListView, setThreadListView] = useState<ThreadListView>("board");

  const threadSortModeTouchedRef = useRef(false);

  const [enqueueThreadSortSave] = useState(createSerialTaskQueue);

  const threadListViewTouchedRef = useRef(false);

  const [enqueueThreadListViewSave] = useState(createSerialTaskQueue);

  useEffect(() => {
    let active = true;
    const revision = startupRevisionRef.current;
    const isCurrent = () => active && revision === startupRevisionRef.current;
    void refreshThreadHistory().then((resolved) => {
      if (active) setThreadHistoryResolved(resolved);
    });
    loadThreadSortMode()
      .then((nextMode) => {
        if (active && !threadSortModeTouchedRef.current) setThreadSortMode(nextMode);
      })
      .catch(() => undefined);
    loadThreadListView()
      .then((nextView) => {
        if (active && !threadListViewTouchedRef.current) setThreadListView(nextView);
      })
      .catch(() => undefined);
    Promise.all([
      sourcesQueue.reload(),
      loadFavoriteBoardsAsTop().catch(() => false),
      // 読込失敗は専用フックで通知し、一覧を空として確定させない。
      favoriteBoardsQueue.reload().catch(() => undefined),
    ])
      .then(async ([, storedFavoriteBoardsAsTop]) => {
        if (!isCurrent()) return;
        const storedSources = sourcesQueue.getCurrent();
        setFavoriteBoardsAsTop(storedFavoriteBoardsAsTop);
        if (storedSources.length === 0) {
          setLoading(false);
          setManagerVisible(true);
        } else if (storedFavoriteBoardsAsTop) {
          setActiveSource(storedSources[0]);
          setBoardListView("favorites");
          setLoading(false);
        } else {
          await openSource(storedSources[0]);
        }
      })
      .catch(() => {
        if (!isCurrent()) return;
        setLoading(false);
        setManagerVisible(true);
        reportError(
          "掲示板設定を読み込めませんでした",
          "保存済み設定を読み込めるまで変更を保存しません。再操作で読み直した後、一覧を確認してください。",
        );
      });
    return () => {
      active = false;
    };
  }, [
    favoriteBoardsQueue,
    sourcesQueue,
    openSource,
    refreshThreadHistory,
    setManagerVisible,
    reportError,
    setThreadHistoryResolved,
    setLoading,
    setBoardListView,
    setActiveSource,
  ]);

  /** 編集や復元の後に、古い起動結果がソース選択を上書きするのを防ぐ。 */
  const invalidateStartupSelection = useCallback(() => {
    startupRevisionRef.current += 1;
  }, []);

  /** 編集または復元済みの並び順を採用し、起動時の読込による上書きを防ぐ。 */
  const applyThreadSortMode = useCallback((nextMode: ThreadSortMode) => {
    threadSortModeTouchedRef.current = true;
    setThreadSortMode(nextMode);
  }, []);

  /** 並び順を即時反映し、変更順を保って端末へ保存する。 */
  const updateThreadSortMode = useCallback(
    (nextMode: ThreadSortMode) => {
      applyThreadSortMode(nextMode);
      void enqueueThreadSortSave(() => saveThreadSortMode(nextMode)).catch(() => {
        reportError(
          "並び順を保存できませんでした",
          "今回の表示には反映しました。次回起動時の設定を保存するには、もう一度選択してください。",
        );
      });
    },
    [applyThreadSortMode, enqueueThreadSortSave, reportError],
  );

  /** 一覧表示を即時に切り替え、操作順を保って次回起動用の選択を保存する。 */
  const selectThreadListView = useCallback(
    (nextView: ThreadListView) => {
      threadListViewTouchedRef.current = true;
      setThreadListView(nextView);
      void enqueueThreadListViewSave(() => saveThreadListView(nextView)).catch(() => {
        reportError(
          "一覧表示を保存できませんでした",
          "今回の表示には反映しました。次回起動時の設定を保存するには、もう一度選択してください。",
        );
      });
    },
    [enqueueThreadListViewSave, reportError],
  );
  return {
    sources,
    sourcesQueue,
    invalidateStartupSelection,
    favoriteBoardsAsTop,
    setFavoriteBoardsAsTop,
    threadSortMode,
    applyThreadSortMode,
    threadListView,
    waitForThreadSortSaves: enqueueThreadSortSave.waitForPending,
    updateThreadSortMode,
    selectThreadListView,
  };
}
