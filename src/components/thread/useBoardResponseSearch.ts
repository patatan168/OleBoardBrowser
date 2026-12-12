/** 板内横断検索の入力、実行中の通信、確定した結果を管理する。 */
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { Keyboard } from "react-native";
import type { FavoriteResponseSearch } from "@/functions/common/favoriteSearch";
import { getSearchRegexError } from "@/functions/common/searchQuery";
import {
  type BoardResponseSearchField,
  type BoardResponseSearchProgress,
  type BoardResponseSearchResult,
  getBoardResponseSearchHighlightQuery,
  MAX_BOARD_RESPONSE_SEARCH_RESULTS,
  searchBoardResponses,
} from "@/functions/thread/boardResponseSearch";
import type { Thread } from "@/functions/thread/fetchThreads";

type ResultSnapshot = {
  searchQuery: string;
  field: BoardResponseSearchField;
  highlightQuery: string;
  orMode: boolean;
  regexMode: boolean;
  items: BoardResponseSearchResult[];
};

const EMPTY_RESULT_SNAPSHOT: ResultSnapshot = {
  searchQuery: "",
  field: "all",
  highlightQuery: "",
  orMode: false,
  regexMode: false,
  items: [],
};

type SearchFeedback =
  | { kind: "idle" }
  | { kind: "running"; progress: BoardResponseSearchProgress; matchCount: number }
  | { kind: "cancelling" | "settled" | "failed"; message: string | null };
const IDLE_FEEDBACK = { kind: "idle" } as const;

/** 完了までに観測した中断、件数上限、取得失敗をまとめて表示する。 */
function formatSearchFeedback(result: Awaited<ReturnType<typeof searchBoardResponses>>) {
  const messages: string[] = [];
  if (result.cancelled) {
    messages.push(
      result.results.length > 0
        ? "検索を中止しました。完了した範囲の結果を表示しています。"
        : "検索を中止しました。完了した範囲に一致するレスはありませんでした。",
    );
  }
  if (result.truncated) {
    messages.push(`${MAX_BOARD_RESPONSE_SEARCH_RESULTS}件で表示を打ち切りました。検索語を絞り込んでください。`);
  }
  if (result.failedThreadCount > 0) messages.push(`${result.failedThreadCount}件のスレッドを取得できませんでした。`);
  return messages.join(" ") || null;
}

/**
 * 板の切替や画面の終了で古い検索を破棄し、中止ボタンでは取得済みの結果を確定する。
 * @param visible 検索画面の表示有無。
 * @param boardUrl 現在の検索範囲を識別する板URL。
 * @param threads 検索対象のスレッド。
 */
export function useBoardResponseSearch(visible: boolean, boardUrl: string, threads: readonly Thread[]) {
  const [query, setQuery] = useState("");
  const [field, setField] = useState<BoardResponseSearchField>("all");
  const [searchOrMode, setSearchOrMode] = useState(false);
  const [searchRegexMode, setSearchRegexMode] = useState(false);
  const [resultSnapshot, setResultSnapshot] = useState(EMPTY_RESULT_SNAPSHOT);
  const [feedback, setFeedback] = useState<SearchFeedback>(IDLE_FEEDBACK);
  const activeSearchRef = useRef<AbortController | null>(null);
  const activeBoard = visible ? boardUrl : null;
  const normalizedQuery = query.trim();
  const searchRegexError = searchRegexMode ? getSearchRegexError(query) : null;
  const searchDisabled = !normalizedQuery || feedback.kind === "running" || threads.length === 0 || !!searchRegexError;

  /** 結果と進捗を無効化してから、実行中の取得を中断する。 */
  const invalidateSearch = useCallback(() => {
    const controller = activeSearchRef.current;
    activeSearchRef.current = null;
    controller?.abort();
  }, []);

  // 板のURLが変わってもモーダルのインスタンスが残る場合がある。
  useLayoutEffect(() => {
    if (activeBoard === null) return;
    setQuery("");
    setField("all");
    setSearchOrMode(false);
    setSearchRegexMode(false);
    setResultSnapshot(EMPTY_RESULT_SNAPSHOT);
    setFeedback(IDLE_FEEDBACK);
    return invalidateSearch;
  }, [activeBoard, invalidateSearch]);

  /** 画面の閉鎖時は、未確定の結果を表示しない。 */
  function discardSearch() {
    invalidateSearch();
    setFeedback(IDLE_FEEDBACK);
  }

  /** 現在の入力を固定して走査し、この実行が有効な間だけ結果を反映する。 */
  async function startSearch() {
    if (activeBoard === null || searchDisabled || activeSearchRef.current?.signal.aborted === false) return;
    Keyboard.dismiss();
    const controller = new AbortController();
    activeSearchRef.current = controller;
    const isCurrent = () => activeSearchRef.current === controller;
    setFeedback({
      kind: "running",
      progress: { completedThreadCount: 0, failedThreadCount: 0, totalThreadCount: threads.length },
      matchCount: 0,
    });
    try {
      const result = await searchBoardResponses({
        threads,
        query: normalizedQuery,
        field,
        orMode: searchOrMode,
        regexMode: searchRegexMode,
        signal: controller.signal,
        onMatches: (matches) => {
          if (!isCurrent()) return;
          setFeedback((current) =>
            current.kind === "running" ? { ...current, matchCount: current.matchCount + matches.length } : current,
          );
        },
        onProgress: (progress) => {
          if (!isCurrent()) return;
          setFeedback((current) => (current.kind === "running" ? { ...current, progress } : current));
        },
      });
      if (!isCurrent()) return;
      setResultSnapshot({
        searchQuery: normalizedQuery,
        field,
        highlightQuery: getBoardResponseSearchHighlightQuery(normalizedQuery, field, searchRegexMode),
        orMode: searchOrMode,
        regexMode: searchRegexMode,
        items: result.results,
      });
      setFeedback({ kind: "settled", message: formatSearchFeedback(result) });
    } catch {
      if (!isCurrent()) return;
      invalidateSearch();
      setFeedback({ kind: "failed", message: "板内レス検索を完了できませんでした" });
    } finally {
      if (isCurrent()) activeSearchRef.current = null;
    }
  }

  /** 後続スレッドの取得を止め、完了済み範囲の集計を待つ。 */
  function cancelSearch() {
    const controller = activeSearchRef.current;
    if (!controller || controller.signal.aborted) return;
    setFeedback({ kind: "cancelling", message: "検索を中止しています…" });
    controller.abort();
  }

  /** AND・OR指定を切り替えても、次の検索までは確定済み結果を残す。 */
  function changeSearchOrMode(enabled: boolean) {
    setSearchOrMode(enabled);
    setFeedback(IDLE_FEEDBACK);
  }

  /** 正規表現モードではAND・OR指定を解除する。 */
  function changeSearchRegexMode(enabled: boolean) {
    setSearchRegexMode(enabled);
    if (enabled) setSearchOrMode(false);
    setFeedback(IDLE_FEEDBACK);
  }

  /** 保存済みの検索語とモードを入力へ適用する。 */
  function applyFavoriteSearch(favorite: FavoriteResponseSearch) {
    setQuery(favorite.query);
    setSearchOrMode(favorite.orMode);
    setSearchRegexMode(favorite.regexMode);
    setFeedback(IDLE_FEEDBACK);
  }

  const searching = feedback.kind === "running";
  const showingPreviousResults =
    resultSnapshot.searchQuery.length > 0 &&
    (searching ||
      resultSnapshot.searchQuery !== normalizedQuery ||
      resultSnapshot.field !== field ||
      resultSnapshot.orMode !== searchOrMode ||
      resultSnapshot.regexMode !== searchRegexMode);

  return {
    query,
    setQuery,
    field,
    setField,
    searchOrMode,
    searchRegexMode,
    searchRegexError,
    searchDisabled,
    resultSnapshot,
    showingPreviousResults,
    searching,
    searched: feedback.kind === "settled",
    progress: searching ? feedback.progress : null,
    runMatchCount: searching ? feedback.matchCount : 0,
    message: "message" in feedback ? feedback.message : null,
    startSearch,
    cancelSearch,
    discardSearch,
    changeSearchOrMode,
    changeSearchRegexMode,
    applyFavoriteSearch,
  };
}
