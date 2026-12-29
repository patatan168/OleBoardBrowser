/** 通常・保存済みスレッドへの遷移と初回取得の引き継ぎを担当する。 */

import type { Dispatch, RefObject, SetStateAction } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { OpenedThread } from "@/components/home/homeScreenTypes";
import type { ThreadArchiveContent } from "@/functions/archive/threadArchive";
import { getBoardFallbackName, getBoardUrlKey } from "@/functions/board/boardDisplay";
import type { BoardThreadBaseline } from "@/functions/board/boardUpdateSoundPolicy";
import type { Board } from "@/functions/board/fetchBoards";
import { saveThreadListCache } from "@/functions/common/navigationCache";
import { fetchDatUpdate } from "@/functions/dat/fetchDat";
import type { BoardResponseSearchResult } from "@/functions/thread/boardResponseSearch";
import { fetchThreads, type Thread } from "@/functions/thread/fetchThreads";
import { startInitialThreadDatRequest } from "@/functions/thread/initialThreadDatRequest";
import type { BulletinBoardDestination } from "@/functions/thread/responseUrl";
import { loadThreadParsedCache, type ThreadHistoryEntry } from "@/functions/thread/threadCache";
import { runThreadDatUpdateExclusive } from "@/functions/thread/threadDatUpdateCoordinator";
import { traceThreadLayout } from "@/functions/thread/threadLayoutTrace";
import { updateThreadListResponseCount } from "@/functions/thread/threadListHistory";
import { loadThreadReadPosition } from "@/functions/thread/threadReadPosition";

import type { CatalogRequestScope } from "./useHomeCatalogRequests";

const BOARD_URL_HISTORY_LIMIT = 5;
const THREAD_URL_HISTORY_LIMIT = 5;
// リンクで戻ったスレッドに加えて、最初に開いたスレッドと板にも進めるようにする。
const FORWARD_HISTORY_LIMIT = THREAD_URL_HISTORY_LIMIT + 2;

type BoardReturnEntry = { board: Board; threads: Thread[]; query: string; searchVisible: boolean };
type BoardNavigationEntry = { board: BoardReturnEntry | undefined; reload: boolean };
type LinkedThreadEntry = { thread: OpenedThread; selection: BoardNavigationEntry };
type ForwardEntry =
  { board: BoardReturnEntry; reload: boolean } | { thread: OpenedThread; selection?: BoardNavigationEntry };

type Dependencies = {
  threadHistoryResolved: boolean;
  threadHistoryByUrl: Map<string, ThreadHistoryEntry>;
  thread: OpenedThread | null;
  initialDatRequestRef: RefObject<
    | import("@/functions/thread/initialThreadDatRequest").InitialThreadDatRequest<
        import("@/functions/dat/fetchDat").DatUpdate
      >
    | undefined
  >;
  setThreadPresentationReady: Dispatch<SetStateAction<boolean>>;
  setThread: Dispatch<SetStateAction<OpenedThread | null>>;
  knownBoards: Board[];
  openBoard: (nextBoard: Board) => Promise<void>;
  setBoard: Dispatch<SetStateAction<Board | null>>;
  setThreads: Dispatch<SetStateAction<Thread[]>>;
  boardThreadBaselineRef: RefObject<BoardThreadBaseline | null>;
  dismissError: () => void;
  boardRequest: CatalogRequestScope;
  setThreadMomentumNow: Dispatch<SetStateAction<number>>;
  cancelCatalogLoads: () => void;
  setQuery: Dispatch<SetStateAction<string>>;
  setSearchVisible: Dispatch<SetStateAction<boolean>>;
  setLoading: Dispatch<SetStateAction<boolean>>;
  setRefreshing: Dispatch<SetStateAction<boolean>>;
  layoutTestReturnThreadRef: RefObject<OpenedThread | null>;
  setManagerInitialSection: Dispatch<SetStateAction<"identities" | "developer" | "wordMarkers" | null>>;
  setManagerVisible: Dispatch<SetStateAction<boolean>>;
  setArchiveMode: (mode: "return" | null) => void;
  refreshThreadHistory: () => Promise<boolean>;
  threads: Thread[];
  board: Board | null;
  query: string;
  searchVisible: boolean;
  searchOrMode: boolean;
  setSearchOrMode: Dispatch<SetStateAction<boolean>>;
  boardResponseSearchBoard: Board | null;
  setBoardResponseSearchVisible: Dispatch<SetStateAction<boolean>>;
};

/** 再表示時は初回要求やレス指定を使い回さず、最後に読んだ位置を読み直す。 */
function snapshotThread(thread: OpenedThread): OpenedThread {
  return {
    ...thread,
    initialDatRequest: undefined,
    initialResponseNumber: undefined,
    initialHighlightQuery: undefined,
    initialHighlightOrMode: undefined,
    initialHighlightRegexMode: undefined,
  };
}

/** 通常・保存済みスレッドへの遷移と初回取得の引き継ぎを担当する。 */
export function useHomeThreadNavigation({
  threadHistoryResolved,
  threadHistoryByUrl,
  thread,
  initialDatRequestRef,
  setThreadPresentationReady,
  setThread,
  knownBoards,
  openBoard,
  setBoard,
  setThreads,
  boardThreadBaselineRef,
  dismissError,
  boardRequest,
  setThreadMomentumNow,
  cancelCatalogLoads,
  setQuery,
  setSearchVisible,
  setLoading,
  setRefreshing,
  layoutTestReturnThreadRef,
  setManagerInitialSection,
  setManagerVisible,
  setArchiveMode,
  refreshThreadHistory,
  threads,
  board,
  query,
  searchVisible,
  searchOrMode,
  setSearchOrMode,
  boardResponseSearchBoard,
  setBoardResponseSearchVisible,
}: Dependencies) {
  const responseNavigationSequence = useRef(0);
  const boardListSearch = useRef<{ query: string; searchOrMode: boolean } | null>(null);
  const boardReturnHistory = useRef<BoardReturnEntry[]>([]);
  const threadReturnHistory = useRef<LinkedThreadEntry[]>([]);
  const [forwardHistory, setForwardHistory] = useState<ForwardEntry[]>([]);
  useEffect(() => {
    if (!board) {
      boardReturnHistory.current = [];
      boardListSearch.current = null;
    }
  }, [board]);
  const threadOpen = thread !== null;
  useEffect(() => {
    if (!threadOpen) threadReturnHistory.current = [];
  }, [threadOpen]);

  /** 一覧の切替や新しい遷移で、戻る前の経路を破棄する。 */
  const clearForwardHistory = useCallback(() => {
    setForwardHistory((current) => (current.length === 0 ? current : []));
  }, []);

  /** 板一覧からの通常選択は、URL移動の戻り履歴を引き継がずに開始する。 */
  const openSelectedBoard = useCallback(
    (nextBoard: Board) => {
      clearForwardHistory();
      boardReturnHistory.current = [];
      threadReturnHistory.current = [];
      boardListSearch.current = searchVisible ? { query, searchOrMode } : null;
      setSearchVisible(false);
      return openBoard(nextBoard);
    },
    [clearForwardHistory, openBoard, query, searchVisible, searchOrMode, setSearchVisible],
  );
  /** 未取得DATと閲覧位置をタップ時に取得開始し、更新の排他権ごと初回ローダーへ引き継ぐ。 */
  const presentOnlineThread = useCallback(
    (nextThread: OpenedThread) => {
      const hasCache = threadHistoryByUrl.get(nextThread.url)?.hasCache === true;
      const initialCacheAbsent = threadHistoryResolved && !hasCache;
      traceThreadLayout("thread-open-request", { initialCacheAbsent });
      const sameThread = thread?.url === nextThread.url;
      const pendingRequest = initialDatRequestRef.current;
      const samePendingRequest = pendingRequest?.url === nextThread.url;
      if (!sameThread && !samePendingRequest) pendingRequest?.cancel();
      const initialDatRequest = sameThread
        ? thread.initialDatRequest
        : samePendingRequest
          ? pendingRequest
          : initialCacheAbsent && !nextThread.archivedContent
            ? startInitialThreadDatRequest(nextThread.url, runThreadDatUpdateExclusive, (signal, onPreview) => {
                traceThreadLayout("dat-tap-fetch-start");
                // レス指定や検索結果は途中の先頭レスを表示しないため、先行変換も省く。
                const preview =
                  nextThread.initialResponseNumber !== undefined || nextThread.initialHighlightQuery?.trim()
                    ? undefined
                    : onPreview;
                return fetchDatUpdate(nextThread.url, 0, "", signal, preview);
              })
            : undefined;
      initialDatRequestRef.current = initialDatRequest;
      // 保存済みレスの非同期読込を画面準備と重ねる。ローダーは同じ進行中の読込か検証済み結果を使う。
      if (hasCache && !sameThread && !nextThread.archivedContent) {
        void loadThreadParsedCache(nextThread.url).catch(() => undefined);
      }
      void loadThreadReadPosition(nextThread.url).catch(() => undefined);
      // スレッド間の移動では前面を維持し、タイトルの再計測中に背面の一覧を見せない。
      if (!threadOpen) setThreadPresentationReady(false);
      setThread({
        ...nextThread,
        initialCacheAbsent,
        initialDatRequest,
      });
    },
    [
      threadHistoryByUrl,
      threadHistoryResolved,
      threadOpen,
      thread?.url,
      thread?.initialDatRequest,
      setThreadPresentationReady,
      initialDatRequestRef,
      setThread,
    ],
  );

  /** 一覧や検索結果から新しい閲覧経路を開始する。 */
  const openOnlineThread = useCallback(
    (nextThread: OpenedThread) => {
      clearForwardHistory();
      threadReturnHistory.current = [];
      presentOnlineThread(nextThread);
    },
    [clearForwardHistory, presentOnlineThread],
  );

  /** リンクを開く直前のスレッドと、その背面に表示していた一覧を保持する。 */
  const snapshotLinkedThread = useCallback(
    (current: OpenedThread): LinkedThreadEntry => ({
      thread: snapshotThread(current),
      selection: {
        board: board ? { board, threads, query, searchVisible } : undefined,
        reload: board !== null && boardThreadBaselineRef.current?.boardUrl !== board.url,
      },
    }),
    [board, boardThreadBaselineRef, query, searchVisible, threads],
  );

  /** 直前のスレッドを記録し、上限を超えたときは一番古い戻り先を捨てる。 */
  const rememberThreadLinkSource = useCallback(
    (current: OpenedThread) => {
      const history = threadReturnHistory.current;
      history.push(snapshotLinkedThread(current));
      if (history.length > THREAD_URL_HISTORY_LIMIT) history.shift();
    },
    [snapshotLinkedThread],
  );

  /** レス中の掲示板リンクを板一覧またはスレッド画面としてアプリ内で開く。 */
  const openBulletinBoardUrl = useCallback(
    (destination: BulletinBoardDestination) => {
      if (destination.type === "thread" && thread?.url === destination.threadUrl) {
        if (destination.initialResponseNumber !== undefined) {
          presentOnlineThread({
            ...snapshotThread(thread),
            initialResponseNumber: destination.initialResponseNumber,
            navigationKey: `${destination.threadUrl}:response-navigation:${++responseNavigationSequence.current}`,
          });
        }
        return;
      }

      clearForwardHistory();
      const boardKey = getBoardUrlKey(destination.boardUrl);
      const nextBoard = knownBoards.find((item) => getBoardUrlKey(item.url) === boardKey) ?? {
        name: getBoardFallbackName(destination.boardUrl),
        url: destination.boardUrl,
      };

      if (destination.type === "thread" && thread) {
        rememberThreadLinkSource(thread);
      } else if (board && getBoardUrlKey(board.url) !== boardKey) {
        boardReturnHistory.current = [...boardReturnHistory.current, { board, threads, query, searchVisible }].slice(
          -BOARD_URL_HISTORY_LIMIT,
        );
      }
      setSearchVisible(false);

      if (destination.type === "board") {
        threadReturnHistory.current = [];
        setThreadPresentationReady(false);
        setThread(null);
        void openBoard(nextBoard);
        return;
      }

      setBoard(nextBoard);
      setThreads([]);
      boardThreadBaselineRef.current = null;
      dismissError();
      presentOnlineThread({
        key: destination.threadKey,
        title: destination.threadUrl,
        responseCount: 0,
        url: destination.threadUrl,
        boardUrl: destination.boardUrl,
        initialResponseNumber: destination.initialResponseNumber,
        navigationKey:
          destination.initialResponseNumber === undefined
            ? undefined
            : `${destination.threadUrl}:response-navigation:${++responseNavigationSequence.current}`,
      });

      const request = boardRequest.start();
      void fetchThreads(destination.boardUrl, request.signal)
        .then((nextThreads) => {
          if (!request.isCurrent()) return;
          setThreads(nextThreads);
          boardThreadBaselineRef.current = { boardUrl: destination.boardUrl, threads: nextThreads };
          void saveThreadListCache(destination.boardUrl, nextThreads).catch(() => undefined);
          setThreadMomentumNow(Date.now());
          const linkedThread = nextThreads.find((item) => item.key === destination.threadKey);
          if (!linkedThread) return;
          setThread((current) =>
            current?.url === destination.threadUrl
              ? { ...current, ...linkedThread, boardUrl: destination.boardUrl }
              : current,
          );
        })
        .catch(() => undefined)
        .finally(request.finish);
    },
    [
      dismissError,
      clearForwardHistory,
      knownBoards,
      openBoard,
      presentOnlineThread,
      setThreads,
      boardRequest,
      boardThreadBaselineRef,
      setThreadPresentationReady,
      setThreadMomentumNow,
      setBoard,
      setThread,
      board,
      threads,
      query,
      searchVisible,
      setSearchVisible,
      rememberThreadLinkSource,
      thread,
    ],
  );

  /** 直前の取得を中止し、保存した板の一覧と、指定があればスレッドを表示する。 */
  const restoreBoardSelection = useCallback(
    (selection?: BoardNavigationEntry, nextThread?: OpenedThread) => {
      const previous = selection?.board;
      cancelCatalogLoads();
      setBoard(previous?.board ?? null);
      setThreads(previous?.threads ?? []);
      boardThreadBaselineRef.current = previous ? { boardUrl: previous.board.url, threads: previous.threads } : null;
      setQuery(previous?.query ?? "");
      setSearchVisible(previous?.searchVisible ?? false);
      setThreadMomentumNow(Date.now());
      dismissError();
      setLoading(false);
      setRefreshing(false);
      if (previous && selection?.reload) {
        void openBoard(previous.board);
        setQuery(previous.query);
      }
      if (nextThread) {
        presentOnlineThread(nextThread);
      } else {
        setThreadPresentationReady(false);
        setThread(null);
      }
    },
    [
      setQuery,
      setSearchVisible,
      cancelCatalogLoads,
      setThread,
      boardThreadBaselineRef,
      setThreadPresentationReady,
      setRefreshing,
      setLoading,
      setBoard,
      setThreads,
      setThreadMomentumNow,
      dismissError,
      openBoard,
      presentOnlineThread,
    ],
  );

  /** URLで開く直前の板へ戻り、履歴がなければ板一覧へ戻る。 */
  const goBackToBoard = useCallback(() => {
    if (board) {
      const entry = {
        board: { board, threads, query, searchVisible },
        reload: boardThreadBaselineRef.current?.boardUrl !== board.url,
      };
      setForwardHistory((current) => [entry, ...current].slice(0, FORWARD_HISTORY_LIMIT));
    }
    const previous = boardReturnHistory.current.pop();
    restoreBoardSelection({ board: previous, reload: false });
    if (!previous && boardListSearch.current) {
      setQuery(boardListSearch.current.query);
      setSearchOrMode(boardListSearch.current.searchOrMode);
      setSearchVisible(true);
    }
  }, [
    board,
    boardThreadBaselineRef,
    query,
    restoreBoardSelection,
    searchVisible,
    threads,
    setQuery,
    setSearchOrMode,
    setSearchVisible,
  ]);

  /** 戻る直前の画面を順に開き直し、同じ経路を再び戻れるようにする。 */
  const goForward = useCallback(() => {
    const entry = forwardHistory[0];
    if (!entry) return;
    setForwardHistory(forwardHistory.slice(1));
    if ("thread" in entry) {
      if (entry.selection) {
        if (thread) rememberThreadLinkSource(thread);
        restoreBoardSelection(entry.selection, entry.thread);
      } else {
        presentOnlineThread(entry.thread);
      }
      return;
    }
    if (board) {
      boardReturnHistory.current = [...boardReturnHistory.current, { board, threads, query, searchVisible }].slice(
        -BOARD_URL_HISTORY_LIMIT,
      );
    } else boardListSearch.current = searchVisible ? { query, searchOrMode } : null;
    restoreBoardSelection(entry);
  }, [
    board,
    forwardHistory,
    presentOnlineThread,
    query,
    restoreBoardSelection,
    searchVisible,
    searchOrMode,
    rememberThreadLinkSource,
    thread,
    threads,
  ]);

  /** 板切替などの明示的な一覧表示では、URLの戻り履歴も終了する。 */
  const showBoardList = useCallback(() => {
    clearForwardHistory();
    boardReturnHistory.current = [];
    threadReturnHistory.current = [];
    restoreBoardSelection();
  }, [clearForwardHistory, restoreBoardSelection]);

  /** リンク元へ戻り、リンク履歴が尽きた場合は閲覧開始時の一覧に戻る。 */
  const closeThread = useCallback(() => {
    if (thread?.layoutTest) {
      setThreadPresentationReady(false);
      setThread(layoutTestReturnThreadRef.current);
      layoutTestReturnThreadRef.current = null;
      setManagerInitialSection("developer");
      setManagerVisible(true);
      return;
    }
    const previous = thread ? threadReturnHistory.current.pop() : undefined;
    if (thread && previous) {
      const entry = snapshotLinkedThread(thread);
      setForwardHistory((current) => [entry, ...current].slice(0, FORWARD_HISTORY_LIMIT));
      restoreBoardSelection(previous.selection, previous.thread);
      return;
    }
    const returnToArchive = thread?.archivedContent !== undefined;
    if (thread && !returnToArchive) {
      const entry = { thread: snapshotThread(thread) };
      setForwardHistory((current) => [entry, ...current].slice(0, FORWARD_HISTORY_LIMIT));
    }
    setThreadPresentationReady(false);
    setThread(null);
    if (returnToArchive) setArchiveMode("return");
    else void refreshThreadHistory();
  }, [
    refreshThreadHistory,
    restoreBoardSelection,
    snapshotLinkedThread,
    thread,
    setManagerVisible,
    setManagerInitialSection,
    setArchiveMode,
    setThreadPresentationReady,
    setThread,
    layoutTestReturnThreadRef,
  ]);

  /** スレッド内のDAT更新で確定したレス数を、戻り先の板一覧と保存キャッシュへ反映する。 */
  const handleThreadResponseCountChange = useCallback(
    (threadUrl: string, responseCount: number) => {
      const nextThreads = updateThreadListResponseCount(threads, threadUrl, responseCount);
      if (nextThreads !== threads) {
        setThreads(nextThreads);
        if (board) void saveThreadListCache(board.url, nextThreads).catch(() => undefined);
        setThreadMomentumNow(Date.now());
      }
      setThread((current) =>
        current?.url.replace(/\/+$/u, "") === threadUrl.replace(/\/+$/u, "") && current.responseCount !== responseCount
          ? { ...current, responseCount }
          : current,
      );
    },
    [board, threads, setThreads, setThreadMomentumNow, setThread],
  );

  /** 選択した保存済みDATを通信せずスレッド閲覧画面で開く。 */
  const openArchivedThread = (content: ThreadArchiveContent) => {
    clearForwardHistory();
    threadReturnHistory.current = [];
    setArchiveMode(null);
    setThreadPresentationReady(false);
    setThread({
      key: content.entry.id,
      title: content.entry.title,
      responseCount: content.entry.responseCount,
      url: `archive://${content.entry.id}`,
      boardUrl: "",
      archivedContent: content,
    });
  };

  /** 横断検索結果のスレッドを開き、該当レスと検索語を初期表示に引き継ぐ。 */
  const openBoardResponseSearchResult = useCallback(
    (
      result: BoardResponseSearchResult,
      highlightQuery: string,
      highlightOrMode: boolean,
      highlightRegexMode: boolean,
    ) => {
      if (!boardResponseSearchBoard) return;
      setBoardResponseSearchVisible(false);
      openOnlineThread({
        ...result.thread,
        boardUrl: boardResponseSearchBoard.url,
        initialResponseNumber: result.response.index,
        initialHighlightQuery: highlightQuery,
        initialHighlightOrMode: highlightOrMode,
        initialHighlightRegexMode: highlightRegexMode,
      });
    },
    [boardResponseSearchBoard, openOnlineThread, setBoardResponseSearchVisible],
  );
  return {
    openOnlineThread,
    openBulletinBoardUrl,
    openSelectedBoard,
    goBackToBoard,
    canGoForward: forwardHistory.length > 0,
    goForward,
    clearForwardHistory,
    showBoardList,
    closeThread,
    handleThreadResponseCountChange,
    openArchivedThread,
    openBoardResponseSearchResult,
  };
}
