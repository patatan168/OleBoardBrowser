/** アップロード履歴の入力値・保持期限・件数上限を正規化する。 */
import { parseExternalHttpUrl } from "@/functions/common/externalUrlPolicy";
import type { UploadHistoryServiceId } from "./uploadHistoryImport.ts";
import { normalizeUploadHistoryTitle } from "./uploadHistoryTitle.ts";
import type { UploadMediaKind, UploadServiceId } from "./uploadSettings";

const MAX_HISTORY_ITEMS = 100;
const TEMPORARY_RETENTION_MS: Partial<Record<UploadServiceId, number>> = {
  litterbox: 72 * 60 * 60 * 1000,
  uguu: 3 * 60 * 60 * 1000,
};

export type UploadHistoryEntry = {
  id: string;
  url: string;
  serviceId: UploadHistoryServiceId;
  fileName: string;
  uploadedAt: number;
  mediaKind: UploadMediaKind;
  title?: string;
  retentionUnknown?: boolean;
  remoteDeleteKey?: string;
};

/** 不正な保存値を除外し、日時の新しい順へ正規化する。 */
export function normalizeUploadHistory(value: unknown, includeExpired = false): UploadHistoryEntry[] {
  if (!Array.isArray(value)) return [];
  const now = Date.now();
  return value
    .flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const entry = item as Partial<UploadHistoryEntry>;
      if (
        typeof entry.id !== "string" ||
        typeof entry.url !== "string" ||
        parseExternalHttpUrl(entry.url)?.protocol !== "https:" ||
        !["catbox", "gyazo", "imgbb", "litterbox", "uguu", "unknown"].includes(entry.serviceId ?? "") ||
        typeof entry.uploadedAt !== "number" ||
        !Number.isFinite(entry.uploadedAt)
      ) {
        return [];
      }
      const retentionUnknown = entry.retentionUnknown === true;
      const retention =
        entry.serviceId === "unknown" ? undefined : TEMPORARY_RETENTION_MS[entry.serviceId as UploadServiceId];
      if (!includeExpired && !retentionUnknown && retention && entry.uploadedAt + retention <= now) return [];
      return [
        {
          id: entry.id,
          url: entry.url,
          serviceId: entry.serviceId as UploadHistoryServiceId,
          fileName: typeof entry.fileName === "string" ? entry.fileName : "",
          uploadedAt: entry.uploadedAt,
          mediaKind: entry.mediaKind === "video" ? ("video" as const) : ("image" as const),
          title: typeof entry.title === "string" ? normalizeUploadHistoryTitle(entry.title) : undefined,
          retentionUnknown,
          remoteDeleteKey: typeof entry.remoteDeleteKey === "string" ? entry.remoteDeleteKey : undefined,
        },
      ];
    })
    .sort((left, right) => right.uploadedAt - left.uploadedAt)
    .slice(0, MAX_HISTORY_ITEMS);
}
