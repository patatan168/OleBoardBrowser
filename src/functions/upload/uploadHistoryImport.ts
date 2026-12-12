import type { UploadMediaKind, UploadServiceId } from "@/functions/upload/uploadSettings";
import { normalizeUploadHistoryTitle } from "./uploadHistoryTitle.ts";

export type UploadHistoryServiceId = UploadServiceId | "unknown";

export type ImportedUploadHistoryEntry = Readonly<{
  fileName: string;
  id: string;
  mediaKind: UploadMediaKind;
  retentionUnknown: true;
  serviceId: UploadHistoryServiceId;
  title?: string;
  uploadedAt: number;
  url: string;
}>;

const VIDEO_PATH_PATTERN = /\.(?:m4v|mov|mp4|webm)$/i;

/** 配信ホストから、履歴表示に利用する既知アップロードサービスを判定する。 */
export function inferUploadHistoryService(url: URL): UploadHistoryServiceId {
  const host = url.hostname.toLowerCase();
  if (host === "files.catbox.moe") return "catbox";
  if (host === "litter.catbox.moe") return "litterbox";
  if (host === "i.gyazo.com") return "gyazo";
  if (host === "i.ibb.co") return "imgbb";
  if (host === "uguu.se" || host.endsWith(".uguu.se")) return "uguu";
  return "unknown";
}

/** HTTPS画像URLと任意タイトルを、期限不明の外部インポート履歴へ正規化する。 */
export function createImportedUploadHistoryEntry(
  input: string,
  importedAt = Date.now(),
  title = "",
): ImportedUploadHistoryEntry {
  const trimmed = input.trim();
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error("正しい画像URLを入力してください");
  }
  if (url.protocol !== "https:" || url.username || url.password) {
    throw new Error("HTTPSの画像URLを入力してください");
  }
  url.hash = "";
  const normalizedUrl = url.toString();
  const encodedFileName = url.pathname.split("/").filter(Boolean).at(-1) ?? "";
  let fileName = encodedFileName;
  try {
    fileName = decodeURIComponent(encodedFileName);
  } catch {}
  const normalizedTitle = normalizeUploadHistoryTitle(title);
  return {
    fileName: fileName || url.hostname,
    id: `import:${normalizedUrl}`,
    mediaKind: VIDEO_PATH_PATTERN.test(url.pathname) ? "video" : "image",
    retentionUnknown: true,
    serviceId: inferUploadHistoryService(url),
    ...(normalizedTitle ? { title: normalizedTitle } : {}),
    uploadedAt: Number.isFinite(importedAt) ? importedAt : Date.now(),
    url: normalizedUrl,
  };
}
