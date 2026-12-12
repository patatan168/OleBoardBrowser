import type { Thread } from "@/functions/thread/fetchThreads";
import type { ThreadHistoryEntry } from "@/functions/thread/threadCache";

export type ThreadListHistoryState = {
  newResponseCount: number;
  visited: boolean;
};

/**
 * 現在のレス数と閲覧履歴から、スレッド一覧の既読表示と新着件数を返す。
 * DATキャッシュの有無は閲覧済みレス数の記録と独立しているため判定に使用しない。
 * @param responseCount subject.txtに記載された現在のレス数。
 * @param historyEntry 対応する閲覧履歴。未閲覧の場合はundefined。
 * @returns 既読背景の有無と0以上の新着レス数。
 */
export function getThreadListHistoryState(
  responseCount: number,
  historyEntry: Pick<ThreadHistoryEntry, "responseCount"> | undefined,
): ThreadListHistoryState {
  if (!historyEntry) return { newResponseCount: 0, visited: false };
  return {
    newResponseCount: historyEntry.responseCount > 0 ? Math.max(0, responseCount - historyEntry.responseCount) : 0,
    visited: true,
  };
}

/**
 * DAT更新で確定したレス数を、現在保持している板のスレッド一覧へ反映する。
 * @param threads 現在のスレッド一覧。
 * @param threadUrl 更新したスレッドURL。
 * @param responseCount DATから確定したレス数。
 * @returns 対象がありレス数が変わった場合だけ新しい一覧。それ以外は元の配列。
 */
export function updateThreadListResponseCount(threads: Thread[], threadUrl: string, responseCount: number): Thread[] {
  if (!Number.isSafeInteger(responseCount) || responseCount < 0) return threads;
  const normalizedTarget = threadUrl.replace(/\/+$/u, "");
  let changed = false;
  const nextThreads = threads.map((thread) => {
    if (thread.url.replace(/\/+$/u, "") !== normalizedTarget || thread.responseCount === responseCount) return thread;
    changed = true;
    return { ...thread, responseCount };
  });
  return changed ? nextThreads : threads;
}
