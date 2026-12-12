import type { ThreadArchiveContent, ThreadArchiveEntry } from "./threadArchiveTypes";

/** 実行環境別の実装がない場合にアーカイブ一覧を空で返す。 */
export async function loadArchiveEntries(): Promise<ThreadArchiveEntry[]> {
  return [];
}

/** 実行環境別の実装がない場合にアーカイブ保存の非対応を通知する。 */
export async function saveArchiveContent(_content: ThreadArchiveContent): Promise<void> {
  throw new Error("この環境ではDATアーカイブを保存できません");
}

/** 実行環境別の実装がない場合にアーカイブ読み込みの非対応を通知する。 */
export async function loadArchiveContent(_entry: ThreadArchiveEntry): Promise<ThreadArchiveContent> {
  throw new Error("この環境ではDATアーカイブを読み込めません");
}

/** 実行環境別の実装がない場合に名前変更の非対応を通知する。 */
export async function renameArchiveEntry(_id: string, _title: string): Promise<ThreadArchiveEntry[]> {
  throw new Error("この環境ではアーカイブ名を変更できません");
}

/** 実行環境別の実装がない場合に削除の非対応を通知する。 */
export async function deleteArchiveEntry(_id: string): Promise<ThreadArchiveEntry[]> {
  throw new Error("この環境ではDATアーカイブを削除できません");
}
