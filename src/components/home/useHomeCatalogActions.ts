/** ホームの一覧取得と更新を担当し、古い要求による画面の上書きを防ぐ。 */
import type { Dispatch, RefObject, SetStateAction } from "react";
import { useCallback } from "react";
import type { BoardListView, OpenedThread } from "@/components/home/homeScreenTypes";
import { notifyNewBoardThreads } from "@/functions/board/boardUpdateSound";
import { type BoardThreadBaseline, hasNewBoardThreads } from "@/functions/board/boardUpdateSoundPolicy";
import { readPreferredBoardUrl } from "@/functions/board/boardUrl";
import { type Board, type BoardCategory, fetchBoards } from "@/functions/board/fetchBoards";
import {
  loadBoardMenuCache,
  loadThreadListCache,
  saveBoardMenuCache,
  saveThreadListCache,
} from "@/functions/common/navigationCache";
import type { BbsSource } from "@/functions/source/sourceStorage";
import { fetchThreadCatalog, fetchThreads, type Thread } from "@/functions/thread/fetchThreads";
import { loadThreadHistory, setThreadHistoryEndStates, type ThreadHistoryEntry } from "@/functions/thread/threadCache";
import { createThreadEndStateUpdates } from "@/functions/thread/threadEndDetection";
import { fetchThreadHistoryResponseCounts } from "@/functions/thread/threadHistoryRefresh";

import type { CatalogRequestScope } from "./useHomeCatalogRequests";

type CatalogDependencies = {
  board: Board | null;
  activeSource: BbsSource | null;
  threadHistory: ThreadHistoryEntry[];
  sourceRequest: CatalogRequestScope;
  boardRequest: CatalogRequestScope;
  historyRequest: CatalogRequestScope;
  boardThreadBaselineRef: RefObject<BoardThreadBaseline | null>;
  setBoardListView: Dispatch<SetStateAction<BoardListView>>;
  setActiveSource: Dispatch<SetStateAction<BbsSource | null>>;
  setBoard: Dispatch<SetStateAction<Board | null>>;
  setThreadPresentationReady: Dispatch<SetStateAction<boolean>>;
  setThread: Dispatch<SetStateAction<OpenedThread | null>>;
  setThreads: Dispatch<SetStateAction<Thread[]>>;
  setLoading: Dispatch<SetStateAction<boolean>>;
  setRefreshing: Dispatch<SetStateAction<boolean>>;
  setCategories: Dispatch<SetStateAction<BoardCategory[]>>;
  setThreadHistory: Dispatch<SetStateAction<ThreadHistoryEntry[]>>;
  setThreadHistoryLatestResponseCounts: Dispatch<SetStateAction<Map<string, number>>>;
  setThreadMomentumNow: Dispatch<SetStateAction<number>>;
  setQuery: Dispatch<SetStateAction<string>>;
  dismissError: () => void;
  reportError: (summary: string, detail: string) => void;
  refreshFavoriteBoardNames: (boards: Board[]) => void;
};

/** 掲示板・板・履歴の取得をまとめ、要求世代と中断確認を維持して表示へ反映する。 */
export function useHomeCatalogActions({
  board,
  activeSource,
  threadHistory,
  boardThreadBaselineRef,
  sourceRequest,
  boardRequest,
  historyRequest,
  setBoardListView,
  setActiveSource,
  setBoard,
  setThreadPresentationReady,
  setThread,
  setThreads,
  setLoading,
  setRefreshing,
  setCategories,
  setThreadHistory,
  setThreadHistoryLatestResponseCounts,
  setThreadMomentumNow,
  setQuery,
  dismissError,
  reportError,
  refreshFavoriteBoardNames,
}: CatalogDependencies) {
  /** 取得できた板一覧を表示とキャッシュへ反映し、お気に入りの正式名も更新する。 */
  const publishBoardMenu = useCallback(
    (menuUrl: string, nextCategories: BoardCategory[]) => {
      setCategories(nextCategories);
      void saveBoardMenuCache(menuUrl, nextCategories).catch(() => undefined);
      refreshFavoriteBoardNames(nextCategories.flatMap(({ boards }) => boards));
    },
    [refreshFavoriteBoardNames, setCategories],
  );

  /** 閲覧履歴を再読込し、各板の最新スレッド一覧から新着レス数の比較値を更新する。 */
  const refreshThreadHistoryResponseCounts = useCallback(async () => {
    const request = historyRequest.start();
    /** 保存の待ち時間も含め、別の更新が始まった時点でこの結果の反映を止める。 */
    const requireCurrentRequest = () => {
      if (!request.isCurrent()) throw new Error("閲覧履歴の更新を中断しました");
    };
    try {
      const nextHistory = await loadThreadHistory();
      requireCurrentRequest();
      setThreadHistory(nextHistory);
      if (nextHistory.length === 0) {
        setThreadHistoryLatestResponseCounts(new Map());
        return 0;
      }

      const result = await fetchThreadHistoryResponseCounts(nextHistory, request.signal, fetchThreadCatalog);
      requireCurrentRequest();
      await setThreadHistoryEndStates(result.endStates);
      requireCurrentRequest();
      const endedByUrl = new Map(result.endStates.map((state) => [state.url, state.ended]));
      setThreadHistory((current) =>
        current.map((entry) => ({ ...entry, ended: endedByUrl.get(entry.url) ?? entry.ended })),
      );
      setThreadHistoryLatestResponseCounts(result.latestResponseCounts);
      if (result.requestedBoardCount > 0 && result.failedBoardCount === result.requestedBoardCount) {
        throw new Error("閲覧履歴を更新できませんでした");
      }
      return result.failedBoardCount;
    } finally {
      request.finish();
    }
  }, [historyRequest, setThreadHistory, setThreadHistoryLatestResponseCounts]);

  /** 選択した掲示板のBBSMENUまたは単一板情報を取得する。 */
  const openSource = useCallback(
    async (source: BbsSource) => {
      boardRequest.cancel();
      const { signal, isCurrent: isCurrentRequest, finish } = sourceRequest.start();
      setBoardListView("source");
      setActiveSource(source);
      setBoard(null);
      setThreadPresentationReady(false);
      setThread(null);
      setThreads([]);
      boardThreadBaselineRef.current = null;
      setLoading(true);
      setRefreshing(false);
      dismissError();
      const categoriesRequest = fetchBoards(source.menuUrl, signal);
      void categoriesRequest.catch(() => undefined);
      const cached = await loadBoardMenuCache(source.menuUrl).catch(() => null);
      if (!isCurrentRequest()) return;
      if (cached) {
        setCategories(cached.data);
        setLoading(false);
      }
      try {
        const nextCategories = await categoriesRequest;
        if (!isCurrentRequest()) return;
        publishBoardMenu(source.menuUrl, nextCategories);
      } catch (reason) {
        if (!isCurrentRequest()) return;
        if (!cached) setCategories([]);
        const message = reason instanceof Error ? reason.message : "板一覧を取得できませんでした";
        reportError(
          cached ? "掲示板に接続できませんでした。\n保存済みの板一覧を表示しています" : "掲示板に接続できませんでした",
          cached ? `保存済みの板一覧を表示しています。${message}` : message,
        );
      } finally {
        if (isCurrentRequest()) setLoading(false);
        finish();
      }
    },
    [
      dismissError,
      publishBoardMenu,
      reportError,
      boardThreadBaselineRef,
      sourceRequest,
      boardRequest,
      setBoardListView,
      setActiveSource,
      setBoard,
      setThreadPresentationReady,
      setThread,
      setThreads,
      setLoading,
      setRefreshing,
      setCategories,
    ],
  );

  const openBoard = useCallback(
    async (nextBoard: Board) => {
      sourceRequest.cancel();
      const { signal, isCurrent: isCurrentRequest, finish } = boardRequest.start();
      setBoard(nextBoard);
      setThreads([]);
      boardThreadBaselineRef.current = null;
      setQuery("");
      setLoading(true);
      setRefreshing(false);
      dismissError();
      const threadsRequest = readPreferredBoardUrl(nextBoard.url, fetchThreads, signal);
      void threadsRequest.catch(() => undefined);
      const historyLoad = loadThreadHistory();
      void historyLoad
        .then((nextHistory) => {
          if (isCurrentRequest()) setThreadHistory(nextHistory);
        })
        .catch(() => undefined);
      const cached = await loadThreadListCache(nextBoard.url).catch(() => null);
      if (!isCurrentRequest()) return;
      if (cached) {
        setThreads(cached.data);
        boardThreadBaselineRef.current = { boardUrl: nextBoard.url, threads: cached.data };
        setThreadMomentumNow(Date.now());
        setLoading(false);
      }
      try {
        const { value: nextThreads, url } = await threadsRequest;
        if (!isCurrentRequest()) return;
        if (url !== nextBoard.url) setBoard({ ...nextBoard, url });
        setThreads(nextThreads);
        boardThreadBaselineRef.current = { boardUrl: url, threads: nextThreads };
        void saveThreadListCache(url, nextThreads).catch(() => undefined);
        setThreadMomentumNow(Date.now());
      } catch (reason) {
        if (!isCurrentRequest()) return;
        const message = reason instanceof Error ? reason.message : "スレッド一覧を取得できませんでした";
        reportError(
          cached ? "板に接続できませんでした。\n保存済みの一覧を表示しています" : "板に接続できませんでした",
          cached ? `保存済みのスレッド一覧を表示しています。${message}` : message,
        );
      } finally {
        if (isCurrentRequest()) setLoading(false);
        finish();
      }
    },
    [
      dismissError,
      reportError,
      boardThreadBaselineRef,
      sourceRequest,
      boardRequest,
      setBoard,
      setThreads,
      setLoading,
      setRefreshing,
      setThreadHistory,
      setThreadMomentumNow,
      setQuery,
    ],
  );

  /** 現在選択中の板からスレッド一覧を再取得する。 */
  const refreshThreads = useCallback(async () => {
    if (!board) return;
    const previousCatalog = boardThreadBaselineRef.current;
    const { signal, isCurrent: isCurrentRequest, finish } = boardRequest.start();
    setRefreshing(true);
    dismissError();
    const historyLoad = loadThreadHistory();
    void historyLoad
      .then((nextHistory) => {
        if (isCurrentRequest()) setThreadHistory(nextHistory);
      })
      .catch(() => undefined);
    try {
      const catalog = await fetchThreadCatalog(board.url, signal);
      if (!isCurrentRequest()) return;
      const nextThreads = catalog.threads;
      const latestHistory = await historyLoad.catch(() => threadHistory);
      if (!isCurrentRequest()) return;
      const boardHistory = latestHistory.filter(
        (entry) => entry.boardUrl.replace(/\/+$/u, "") === board.url.replace(/\/+$/u, ""),
      );
      const endStates = createThreadEndStateUpdates(boardHistory, catalog);
      const endedByUrl = new Map(endStates.map((state) => [state.url, state.ended]));
      setThreadHistory((current) =>
        current.map((entry) => ({ ...entry, ended: endedByUrl.get(entry.url) ?? entry.ended })),
      );
      setThreads(nextThreads);
      boardThreadBaselineRef.current = { boardUrl: board.url, threads: nextThreads };
      if (hasNewBoardThreads(previousCatalog, board.url, nextThreads)) {
        void notifyNewBoardThreads(isCurrentRequest).catch(() => undefined);
      }
      void setThreadHistoryEndStates(endStates).catch(() => undefined);
      void saveThreadListCache(board.url, nextThreads).catch(() => undefined);
      setThreadMomentumNow(Date.now());
    } catch (reason) {
      if (!isCurrentRequest()) return;
      reportError(
        "板に接続できませんでした",
        reason instanceof Error ? reason.message : "スレッド一覧を更新できませんでした",
      );
    } finally {
      if (isCurrentRequest()) {
        setLoading(false);
        setRefreshing(false);
      }
      finish();
    }
  }, [
    board,
    boardThreadBaselineRef,
    boardRequest,
    setLoading,
    setRefreshing,
    dismissError,
    setThreadHistory,
    threadHistory,
    setThreads,
    setThreadMomentumNow,
    reportError,
  ]);

  /** 現在の掲示板設定から板一覧を再取得し、表示中の一覧を置き換える。 */
  const refreshBoards = useCallback(async () => {
    if (!activeSource) return;
    const { signal, isCurrent: isCurrentRequest, finish } = sourceRequest.start();
    setRefreshing(true);
    dismissError();
    try {
      const nextCategories = await fetchBoards(activeSource.menuUrl, signal);
      if (!isCurrentRequest()) return;
      publishBoardMenu(activeSource.menuUrl, nextCategories);
    } catch (reason) {
      if (!isCurrentRequest()) return;
      reportError(
        "掲示板に接続できませんでした",
        reason instanceof Error ? reason.message : "板一覧を更新できませんでした",
      );
    } finally {
      if (isCurrentRequest()) {
        setLoading(false);
        setRefreshing(false);
      }
      finish();
    }
  }, [activeSource, sourceRequest, setLoading, setRefreshing, dismissError, publishBoardMenu, reportError]);

  return { openSource, openBoard, refreshThreads, refreshBoards, refreshThreadHistoryResponseCounts };
}
