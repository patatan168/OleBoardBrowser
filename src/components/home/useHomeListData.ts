/** ホーム一覧の検索・並べ替えと、履歴から導出する表示データをまとめる。 */
import { useMemo } from "react";
import type { OpenedThread, ThreadSortDirection } from "@/components/home/homeScreenTypes";
import {
  createBackgroundDatTitleMatcher,
  getEnabledBackgroundDatTitleRules,
} from "@/functions/backgroundDat/backgroundDatPolicy";
import type { BackgroundDatSettings } from "@/functions/backgroundDat/backgroundDatSettings";
import { getBoardFallbackName, getBoardUrlKey } from "@/functions/board/boardDisplay";
import { type BoardListItem, createBoardListItems, filterBoardListItems } from "@/functions/board/boardListItems";
import type { Board, BoardCategory } from "@/functions/board/fetchBoards";
import { filterArrayPreservingIdentity } from "@/functions/common/filterArrayPreservingIdentity";
import { createSearchQueryMatcher } from "@/functions/common/searchQuery";
import { compileNgRules, createNgThreadTitleMatcher } from "@/functions/ng/ngRuleApplication";
import type { NgRule } from "@/functions/ng/ngRules";
import type { Thread } from "@/functions/thread/fetchThreads";
import type { ThreadHistoryEntry } from "@/functions/thread/threadCache";
import { sortThreadsByCreationTime } from "@/functions/thread/threadCreationOrder";
import type { ThreadSortMode } from "@/functions/thread/threadListPreferences";
import { sortThreadsByMomentum } from "@/functions/thread/threadMomentum";

type HomeListDataOptions = {
  query: string;
  searchOrMode: boolean;
  categories: BoardCategory[];
  board: Board | null;
  threads: Thread[];
  ngRules: NgRule[];
  threadSortMode: ThreadSortMode;
  threadSortDirection: ThreadSortDirection;
  threadMomentumNow: number;
  backgroundDatSettings: BackgroundDatSettings;
  favoriteBoards: Board[];
  threadHistory: ThreadHistoryEntry[];
  thread: OpenedThread | null;
  cachedBoardOptions: Board[];
  boardResponseSearchVisible: boolean;
};

const EMPTY_SEARCH_THREADS: Thread[] = [];
const EMPTY_BOARD_ITEMS: BoardListItem[] = [];
const EMPTY_FAVORITE_BOARDS: Board[] = [];
const EMPTY_BACKGROUND_DAT_TARGETS: ReadonlySet<string> = new Set();

/** 一覧のNG判定を検索入力や並べ替えで再利用し、横断検索の候補は画面を開いたときに作る。 */
export function useHomeListData({
  query,
  searchOrMode,
  categories,
  board,
  threads,
  ngRules,
  threadSortMode,
  threadSortDirection,
  threadMomentumNow,
  backgroundDatSettings,
  favoriteBoards,
  threadHistory,
  thread,
  cachedBoardOptions,
  boardResponseSearchVisible,
}: HomeListDataOptions) {
  const listSearchMatcher = useMemo(() => createSearchQueryMatcher(query, searchOrMode), [query, searchOrMode]);
  const hasListSearchQuery = query.trim().length > 0;
  const showingThreads = board !== null;
  const boardItems = useMemo(() => createBoardListItems(categories), [categories]);
  const filteredBoardItems = useMemo<BoardListItem[]>(() => {
    if (showingThreads) return EMPTY_BOARD_ITEMS;
    return hasListSearchQuery ? filterBoardListItems(boardItems, listSearchMatcher) : boardItems;
  }, [boardItems, hasListSearchQuery, listSearchMatcher, showingThreads]);

  const compiledThreadListNgRules = useMemo(
    () =>
      board
        ? compileNgRules(
            ngRules.filter((rule) => rule.field === "title"),
            board.url,
          )
        : [],
    [board, ngRules],
  );
  const matchesThreadTitle = useMemo(
    () => createNgThreadTitleMatcher(compiledThreadListNgRules),
    [compiledThreadListNgRules],
  );
  const visibleThreads = useMemo(
    () =>
      compiledThreadListNgRules.length === 0
        ? threads
        : filterArrayPreservingIdentity(threads, (item) => !matchesThreadTitle(item.title)),
    [compiledThreadListNgRules, matchesThreadTitle, threads],
  );
  const momentumSortTime = threadSortMode === "momentum" ? threadMomentumNow : undefined;
  const sortedThreads = useMemo(() => {
    const sorted =
      threadSortMode === "newest"
        ? sortThreadsByCreationTime(visibleThreads)
        : momentumSortTime !== undefined
          ? sortThreadsByMomentum(visibleThreads, momentumSortTime)
          : visibleThreads;
    return threadSortDirection === "ascending" ? [...sorted].reverse() : sorted;
  }, [momentumSortTime, threadSortDirection, threadSortMode, visibleThreads]);
  const filteredThreads = useMemo(
    () =>
      hasListSearchQuery
        ? filterArrayPreservingIdentity(sortedThreads, (item) => listSearchMatcher(item.title))
        : sortedThreads,
    [hasListSearchQuery, listSearchMatcher, sortedThreads],
  );
  const backgroundDatTitleMatcher = useMemo(() => {
    if (!board) return null;
    const rules = getEnabledBackgroundDatTitleRules(backgroundDatSettings, board.url);
    return rules.length > 0 ? createBackgroundDatTitleMatcher(rules) : null;
  }, [backgroundDatSettings, board]);
  const backgroundDatTargetThreadUrls = useMemo(() => {
    if (!backgroundDatTitleMatcher) return EMPTY_BACKGROUND_DAT_TARGETS;
    const targets = new Set<string>();
    for (const item of filteredThreads) {
      if (backgroundDatTitleMatcher(item.title)) targets.add(item.url);
    }
    return targets;
  }, [backgroundDatTitleMatcher, filteredThreads]);

  const filteredFavoriteBoards = useMemo(() => {
    if (showingThreads) return EMPTY_FAVORITE_BOARDS;
    if (!hasListSearchQuery) return favoriteBoards;
    return favoriteBoards.filter((item) => listSearchMatcher(item.name));
  }, [favoriteBoards, hasListSearchQuery, listSearchMatcher, showingThreads]);

  const threadHistoryByUrl = useMemo(() => new Map(threadHistory.map((entry) => [entry.url, entry])), [threadHistory]);
  const boardResponseSearchBoard = useMemo(() => {
    if (board) return board;
    if (!thread || thread.archivedContent) return null;
    return { name: getBoardFallbackName(thread.boardUrl), url: thread.boardUrl };
  }, [board, thread]);
  const visitedBoardKeys = useMemo(
    () => new Set(threadHistory.map((entry) => getBoardUrlKey(entry.boardUrl)).filter(Boolean)),
    [threadHistory],
  );
  const boardResponseSearchThreads = useMemo(() => {
    if (!boardResponseSearchVisible || !boardResponseSearchBoard) return EMPTY_SEARCH_THREADS;
    const boardKey = getBoardUrlKey(boardResponseSearchBoard.url);
    const threadByUrl = new Map(threads.map((item) => [item.url, item]));
    for (const entry of threadHistory) {
      if (!entry.hasCache || getBoardUrlKey(entry.boardUrl) !== boardKey || threadByUrl.has(entry.url)) continue;
      threadByUrl.set(entry.url, {
        key: entry.url,
        title: entry.title,
        responseCount: entry.responseCount,
        url: entry.url,
      });
    }
    return [...threadByUrl.values()].filter((item) => !matchesThreadTitle(item.title));
  }, [boardResponseSearchBoard, boardResponseSearchVisible, matchesThreadTitle, threadHistory, threads]);

  const knownBoards = useMemo(() => {
    const boardByUrl = new Map<string, Board>();
    for (const item of [
      ...favoriteBoards,
      ...cachedBoardOptions,
      ...categories.flatMap((category) => category.boards),
    ]) {
      boardByUrl.set(getBoardUrlKey(item.url), item);
    }
    if (board) boardByUrl.set(getBoardUrlKey(board.url), board);
    return [...boardByUrl.values()];
  }, [board, cachedBoardOptions, categories, favoriteBoards]);
  const knownBoardUrls = useMemo(() => knownBoards.map((item) => item.url), [knownBoards]);

  return {
    filteredBoardItems,
    filteredThreads,
    backgroundDatTargetThreadUrls,
    filteredFavoriteBoards,
    threadHistoryByUrl,
    boardResponseSearchBoard,
    visitedBoardKeys,
    boardResponseSearchThreads,
    knownBoards,
    knownBoardUrls,
  };
}
