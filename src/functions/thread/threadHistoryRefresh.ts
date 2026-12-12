/** 閲覧履歴の更新を板ごとにまとめ、通信と終了判定を共有する。 */
import type { ThreadHistoryEntry } from "@/functions/thread/threadCache";
import type { ThreadCatalog } from "./fetchThreads";
import { createThreadCatalogLookup } from "./threadEndDetection.ts";

const HISTORY_REFRESH_CONCURRENCY = 4;

type FetchBoardCatalog = (boardUrl: string, signal: AbortSignal) => Promise<ThreadCatalog>;

export type ThreadHistoryRefreshResult = {
  failedBoardCount: number;
  latestResponseCounts: Map<string, number>;
  endStates: { url: string; ended: boolean }[];
  requestedBoardCount: number;
};

/** 通信が応答を返しても、中断済みなら結果の取り込みと次の取得を止める。 */
function requireActiveHistoryRefresh(signal: AbortSignal) {
  if (!signal.aborted) return;
  throw Object.assign(new Error("閲覧履歴の更新を中断しました"), { name: "AbortError" });
}

/**
 * 閲覧履歴に含まれる板を同時取得数を抑えて更新し、スレッドごとの現在レス数を返す。
 * 読了位置である履歴側のレス数は変更しない。
 * @param entries 更新対象の閲覧履歴。
 * @param signal 画面終了や再更新時に通信を中断するシグナル。
 * @param fetchBoardCatalog 板のスレッド一覧と任意のレス上限を取得する処理。
 * @returns 取得できた現在レス数と、取得に失敗した板の数。
 * @throws 更新を中断した場合はAbortError。
 */
export async function fetchThreadHistoryResponseCounts(
  entries: readonly ThreadHistoryEntry[],
  signal: AbortSignal,
  fetchBoardCatalog: FetchBoardCatalog,
): Promise<ThreadHistoryRefreshResult> {
  requireActiveHistoryRefresh(signal);
  const entriesByBoard = new Map<string, ThreadHistoryEntry[]>();
  for (const entry of entries) {
    if (entry.ended) continue;
    const boardEntries = entriesByBoard.get(entry.boardUrl);
    if (boardEntries) boardEntries.push(entry);
    else entriesByBoard.set(entry.boardUrl, [entry]);
  }
  const boards = entriesByBoard.entries();
  const latestResponseCounts = new Map<string, number>();
  const endStates: { url: string; ended: boolean }[] = [];
  let failedBoardCount = 0;

  /** 共有イテレーターから次の板を取り出し、同じ板の履歴へ結果を反映する。 */
  const worker = async () => {
    for (;;) {
      requireActiveHistoryRefresh(signal);
      const next = boards.next();
      if (next.done) return;
      const [boardUrl, boardEntries] = next.value;
      let catalog: ThreadCatalog;
      try {
        catalog = await fetchBoardCatalog(boardUrl, signal);
      } catch {
        requireActiveHistoryRefresh(signal);
        failedBoardCount += 1;
        continue;
      }
      requireActiveHistoryRefresh(signal);
      const catalogLookup = createThreadCatalogLookup(catalog);
      for (const { url, responseCount } of boardEntries) {
        const { ended, latestResponseCount } = catalogLookup.getStatus(url, responseCount);
        endStates.push({ url, ended });
        if (latestResponseCount !== undefined) latestResponseCounts.set(url, latestResponseCount);
      }
    }
  };

  const requestedBoardCount = entriesByBoard.size;
  await Promise.all(Array.from({ length: Math.min(HISTORY_REFRESH_CONCURRENCY, requestedBoardCount) }, worker));
  requireActiveHistoryRefresh(signal);
  return { endStates, failedBoardCount, latestResponseCounts, requestedBoardCount };
}
