import type { UploadHistoryEntry } from "@/functions/upload/uploadHistory";
import { createSearchQueryMatcher } from "../common/searchQuery.ts";

const SERVICE_SEARCH_LABELS: Record<UploadHistoryEntry["serviceId"], string> = {
  catbox: "catbox キャットボックス",
  gyazo: "gyazo ギャゾー",
  imgbb: "imgbb",
  litterbox: "litterbox リターボックス",
  uguu: "uguu",
  unknown: "外部画像 不明",
};

/**
 * ファイル名、URL、サービス、メディア種別を対象にアップロード履歴を絞り込む。
 * @param entries 検索対象のアップロード履歴。
 * @param query 利用者が入力した空白区切りの検索語。
 * @param orMode trueならいずれかの検索語、falseならすべての検索語への一致を求める。
 * @returns 現在のAND・OR条件に一致する履歴。空入力では元の配列を返す。
 */
export function filterUploadHistoryEntries(entries: readonly UploadHistoryEntry[], query: string, orMode = false) {
  const normalizedQuery = query.normalize("NFKC").trim();
  if (!normalizedQuery) return entries;
  const matches = createSearchQueryMatcher(normalizedQuery, orMode);

  return entries.filter((entry) => {
    const mediaLabel = entry.mediaKind === "video" ? "video 動画" : "image 画像";
    const searchableText = [
      entry.title,
      entry.fileName,
      entry.url,
      entry.serviceId,
      SERVICE_SEARCH_LABELS[entry.serviceId],
      mediaLabel,
    ]
      .join(" ")
      .normalize("NFKC");
    return matches(searchableText);
  });
}
