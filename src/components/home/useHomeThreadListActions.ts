/** 一覧の長押しメニューからアーカイブ移動と単件の履歴削除を実行する。 */
import { type Dispatch, type SetStateAction, useRef, useState } from "react";
import type { ThreadActionTarget } from "@/components/thread/ThreadListActionMenu";
import { archiveDatText } from "@/functions/archive/threadArchive";
import { getShitarabaBoardLocation } from "@/functions/board/shitaraba";
import { fetchDatUpdate } from "@/functions/dat/fetchDat";
import { deleteThreadHistory, loadThreadCache, type ThreadHistoryEntry } from "@/functions/thread/threadCache";

type Options = {
  target: ThreadActionTarget | null;
  hasHistory: boolean;
  setTarget: Dispatch<SetStateAction<ThreadActionTarget | null>>;
  setThreadHistory: Dispatch<SetStateAction<ThreadHistoryEntry[]>>;
  setArchiveVisible: Dispatch<SetStateAction<boolean>>;
  dismissError: () => void;
  reportError: (summary: string, detail: string) => void;
};

const HISTORY_DELETE_ERROR = "閲覧履歴を削除できませんでした";

/** 通信に失敗した場合は保存DATを使い、保存もなければ元の通信エラーを伝える。 */
async function fetchDatForArchive(url: string) {
  try {
    return await fetchDatUpdate(url, 0);
  } catch (reason) {
    const cache = await loadThreadCache(url);
    if (!cache) throw reason;
    return cache;
  }
}

/** 操作中の対象を保持し、アーカイブの保存完了後にだけ元の履歴とキャッシュを削除する。 */
export function useHomeThreadListActions({
  target,
  hasHistory,
  setTarget,
  setThreadHistory,
  setArchiveVisible,
  dismissError,
  reportError,
}: Options) {
  const [threadActionBusy, setThreadActionBusy] = useState(false);
  const activeRef = useRef(false);

  /** 履歴と関連キャッシュを削除し、一覧に保存結果を反映する。 */
  const removeHistory = async (url: string) => {
    await deleteThreadHistory(url);
    setThreadHistory((entries) => entries.filter((entry) => entry.url !== url));
  };

  /** 二重実行を防ぎ、成功・失敗にかかわらず操作対象と処理中の表示を解除する。 */
  const run = async (operation: (thread: ThreadActionTarget) => Promise<void>, errorMessage: string) => {
    if (!target || activeRef.current) return;
    activeRef.current = true;
    setThreadActionBusy(true);
    dismissError();
    try {
      await operation(target);
    } catch (reason) {
      reportError(errorMessage, reason instanceof Error ? reason.message : errorMessage);
    } finally {
      setTarget(null);
      activeRef.current = false;
      setThreadActionBusy(false);
    }
  };

  /** DATを独立して保存し、履歴だけ削除に失敗した場合もアーカイブ一覧を開く。 */
  const moveThreadToArchive = () =>
    run(async ({ url, title }) => {
      const { datText, encoding } = await fetchDatForArchive(url);
      await archiveDatText(
        datText,
        title,
        encoding && encoding !== "auto" ? encoding : getShitarabaBoardLocation(url) ? "EUC-JP" : "Shift_JIS",
      );
      if (hasHistory) {
        try {
          await removeHistory(url);
        } catch (reason) {
          reportError(
            "DATはアーカイブしましたが、閲覧履歴を削除できませんでした",
            reason instanceof Error ? reason.message : HISTORY_DELETE_ERROR,
          );
        }
      }
      setArchiveVisible(true);
    }, "DATをアーカイブへ移動できませんでした");

  /** 選択したスレッドの閲覧履歴と関連キャッシュを削除する。 */
  const deleteThreadListHistory = () => run(({ url }) => removeHistory(url), HISTORY_DELETE_ERROR);

  return { threadActionBusy, moveThreadToArchive, deleteThreadListHistory };
}
