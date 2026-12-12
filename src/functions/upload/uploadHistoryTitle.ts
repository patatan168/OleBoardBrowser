import type { UploadHistoryEntry } from "@/functions/upload/uploadHistory";

import { normalizeHistoryTitle as normalizeUploadHistoryTitle } from "../common/historyTitle.ts";

export { normalizeUploadHistoryTitle };

/** アップロード履歴の任意タイトルを優先し、未設定時は元ファイル名を返す。 */
export function getUploadHistoryDisplayTitle(entry: UploadHistoryEntry) {
  const customTitle = normalizeUploadHistoryTitle(entry.title ?? "");
  if (customTitle) return customTitle;
  const fileName = entry.fileName.trim();
  return fileName || `アップロード${entry.mediaKind === "video" ? "動画" : "画像"}`;
}
