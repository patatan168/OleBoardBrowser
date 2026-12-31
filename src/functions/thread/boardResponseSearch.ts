/** 板内のDATを走査し、検索結果に必要なレス情報を返す。 */
import { yieldDatParseControl } from "@/functions/dat/datParseCancellation";
import { runDatParseScheduled } from "@/functions/dat/datParseScheduler";
import { fetchDat } from "@/functions/dat/fetchDat";
import { type DatResponseSearchFields, searchDatResponses } from "@/functions/dat/parseDat";
import type { Thread } from "@/functions/thread/fetchThreads";
import { loadThreadCache } from "@/functions/thread/threadCache";
import { type BoardResponseSearchField, prepareBoardResponseSearch } from "./boardResponseQuery";

export {
  type BoardResponseSearchField,
  createBoardResponseMatcher,
  getBoardResponseSearchHighlightQuery,
  matchesBoardResponse,
} from "./boardResponseQuery";

export type BoardResponseSearchResult = {
  thread: Thread;
  response: DatResponseSearchFields;
};

export type BoardResponseSearchProgress = {
  completedThreadCount: number;
  failedThreadCount: number;
  totalThreadCount: number;
};

type SearchOptions = {
  threads: readonly Thread[];
  query: string;
  field: BoardResponseSearchField;
  orMode: boolean;
  regexMode: boolean;
  signal?: AbortSignal;
  isCancelled?: () => boolean;
  onMatches?: (matches: readonly BoardResponseSearchResult[]) => void;
  onProgress?: (progress: BoardResponseSearchProgress) => void;
};

const SEARCH_CONCURRENCY = 4;
/** 板内検索全体で表示するレス数の上限。 */
export const MAX_BOARD_RESPONSE_SEARCH_RESULTS = 500;

/** 部分文字列が検索終了後も元のDAT全文を保持しないよう、結果の文字列だけを連結し直す。 */
function copySearchText(text: string) {
  return text.length < 2 ? text : [text[0], text.slice(1)].join("");
}

/** 一致したレスだけをDATから切り離す。 */
function copySearchResponse(response: DatResponseSearchFields): DatResponseSearchFields {
  return {
    index: response.index,
    name: copySearchText(response.name),
    date: copySearchText(response.date),
    id: copySearchText(response.id),
    secondaryId: copySearchText(response.secondaryId),
    wacchoi: copySearchText(response.wacchoi),
    donguri: copySearchText(response.donguri),
    body: copySearchText(response.body),
  };
}

/** 短い解析をまとめつつ、複数スレッドを通じて約4msごとに入力と描画へ制御を返す。 */
function createSearchYieldControl() {
  let lastYield = performance.now();
  return async () => {
    if (performance.now() - lastYield < 4) return;
    await yieldDatParseControl();
    lastYield = performance.now();
  };
}

/** キャッシュを優先し、未保存の場合だけスレッドのDAT全文を取得する。 */
async function loadSearchDat(threadUrl: string, signal?: AbortSignal) {
  if (signal?.aborted) throw signal.reason ?? new Error("検索を中断しました");
  const cache = await loadThreadCache(threadUrl, { remember: false }).catch(() => null);
  if (signal?.aborted) throw signal.reason ?? new Error("検索を中断しました");
  return cache?.datText ?? fetchDat(threadUrl, signal);
}

/**
 * 板のスレッドを少数並行で走査し、一致レスだけを上限付きで返す。
 * @param options スレッド一覧、検索条件、キャンセル・進捗通知。
 * @returns 一致レスと失敗・打ち切り状態。
 */
export async function searchBoardResponses({
  threads,
  query,
  field,
  orMode,
  regexMode,
  signal,
  isCancelled = () => false,
  onMatches,
  onProgress,
}: SearchOptions) {
  const results: BoardResponseSearchResult[] = [];
  const threadOrder = new Map(threads.map((thread, index) => [thread.url, index]));
  let nextThreadIndex = 0;
  let completedThreadCount = 0;
  let failedThreadCount = 0;
  let truncated = false;
  const yieldControl = createSearchYieldControl();
  const search = prepareBoardResponseSearch(query, field, orMode, regexMode);
  const workerController = new AbortController();
  const abortWorkers = () => workerController.abort(signal?.reason);
  if (signal?.aborted) abortWorkers();
  else signal?.addEventListener("abort", abortWorkers, { once: true });
  const externallyCancelled = () => signal?.aborted === true || isCancelled();

  const searchNext = async () => {
    while (!workerController.signal.aborted && !externallyCancelled() && !truncated) {
      const index = nextThreadIndex;
      nextThreadIndex += 1;
      const thread = threads[index];
      if (!thread) return;
      let completed = false;
      try {
        await yieldControl();
        if (externallyCancelled() || truncated) return;
        const datText = await loadSearchDat(thread.url, workerController.signal);
        if (externallyCancelled() || truncated) return;
        if (!search.mayMatchDat(datText)) {
          completed = true;
          continue;
        }
        const mayMatchLine = search.lineFilter(datText);
        const responses = await runDatParseScheduled("background", workerController.signal, (parseSignal) =>
          searchDatResponses(datText, 0, {
            signal: parseSignal,
            yieldControl,
            mayMatchLine,
            maxResults: MAX_BOARD_RESPONSE_SEARCH_RESULTS - results.length,
            ...search.selection,
          }),
        );
        if (externallyCancelled() || truncated) return;
        completed = true;
        if (!responses.length) continue;
        const threadMatches = responses
          .slice(0, MAX_BOARD_RESPONSE_SEARCH_RESULTS - results.length)
          .map((response) => ({ thread, response: copySearchResponse(response) }));
        results.push(...threadMatches);
        if (results.length >= MAX_BOARD_RESPONSE_SEARCH_RESULTS) {
          truncated = true;
          workerController.abort(new Error("検索結果が上限に達しました"));
        }
        if (!externallyCancelled()) onMatches?.(threadMatches);
      } catch {
        if (!externallyCancelled() && !truncated) {
          failedThreadCount += 1;
          completed = true;
        }
      } finally {
        if (completed && !externallyCancelled()) {
          completedThreadCount += 1;
          onProgress?.({ completedThreadCount, failedThreadCount, totalThreadCount: threads.length });
        }
      }
    }
  };

  try {
    await Promise.all(Array.from({ length: Math.min(SEARCH_CONCURRENCY, threads.length) }, () => searchNext()));
  } finally {
    signal?.removeEventListener("abort", abortWorkers);
  }
  results.sort((left, right) => {
    const threadDifference = (threadOrder.get(left.thread.url) ?? 0) - (threadOrder.get(right.thread.url) ?? 0);
    return threadDifference || left.response.index - right.response.index;
  });
  return {
    results,
    completedThreadCount,
    failedThreadCount,
    truncated,
    cancelled: signal?.aborted === true || isCancelled(),
  };
}
