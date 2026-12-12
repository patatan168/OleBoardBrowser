import { type Dispatch, type SetStateAction, useCallback } from "react";
import { loadThreadHistory, type ThreadHistoryEntry } from "@/functions/thread/threadCache";

/**
 * 保存済み閲覧履歴を再読込する、失敗許容の更新処理を返す。
 * @param setThreadHistory 履歴表示へ読み込み結果を反映するsetter。
 * @returns 履歴読込の成功可否を返し、失敗しても画面操作を妨げない更新処理。
 */
export function useThreadHistoryRefresh(setThreadHistory: Dispatch<SetStateAction<ThreadHistoryEntry[]>>) {
  return useCallback(async () => {
    try {
      setThreadHistory(await loadThreadHistory());
      return true;
    } catch {
      // 履歴の読み込み失敗だけで板やスレッドの閲覧を妨げない。
      return false;
    }
  }, [setThreadHistory]);
}
