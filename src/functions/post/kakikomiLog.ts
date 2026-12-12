/** 暗号化した書き込み履歴を追記し、利用者の操作でファイルへ出力する。 */

import { downloadGeneratedFile } from "@/functions/common/generatedFileDownload";
import { createSerialTaskQueue } from "@/functions/common/serialTaskQueue";
import { formatKakikomiEntry, type KakikomiEntry } from "@/functions/post/kakikomiFormat";
import { loadKakikomiSettings } from "@/functions/post/kakikomiSettings";

import { KAKIKOMI_LOG_KEY, loadPrivatePostValue, savePrivatePostValue } from "./privatePostStorage";

const enqueueLogAccess = createSerialTaskQueue();

/**
 * 投稿成功記録を端末内のkakikomi.txt内容へ直列に追記する。
 * @param entry 成功した投稿の表示情報と本文。
 * @throws 端末内履歴の読み書きに失敗した場合。
 */
export function recordKakikomiEntry(entry: KakikomiEntry) {
  return enqueueLogAccess(async () => {
    const settings = await loadKakikomiSettings();
    if (!settings.saveHistory) return;
    const current = (await loadPrivatePostValue(KAKIKOMI_LOG_KEY)) ?? "";
    await savePrivatePostValue(KAKIKOMI_LOG_KEY, `${current}${formatKakikomiEntry(entry)}`);
  });
}

/**
 * 保存済みの全投稿履歴をUTF-8のkakikomi.txtとして書き出す。
 * @returns 保存完了、または保存先選択のキャンセル。
 * @throws 履歴が空、またはファイル保存に失敗した場合。
 */
export async function exportKakikomiLog() {
  const contents = await enqueueLogAccess(() => loadPrivatePostValue(KAKIKOMI_LOG_KEY));
  if (!contents) throw new Error("書き込み履歴がありません");
  return downloadGeneratedFile(contents, "kakikomi.txt", "text/plain;charset=utf-8");
}
