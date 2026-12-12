import type { Thread } from "@/functions/thread/fetchThreads";

/**
 * スレッドキーの作成日時（Unix秒）だけで新しい順に並べ替える。
 * @param threads 並べ替えるスレッド一覧。
 * @returns 元配列を変更しない一覧。同日時は元の順番を維持し、日時不明は末尾に置く。
 */
export function sortThreadsByCreationTime(threads: readonly Thread[]): Thread[] {
  return threads
    .map((thread, index) => {
      const timestamp = Number(thread.key);
      return { thread, index, timestamp: Number.isFinite(timestamp) && timestamp > 0 ? timestamp : 0 };
    })
    .sort((left, right) => right.timestamp - left.timestamp || left.index - right.index)
    .map(({ thread }) => thread);
}
