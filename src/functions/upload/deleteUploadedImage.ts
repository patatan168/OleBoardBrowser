/** 履歴上の画像と照合してから、対応するサービスへ削除を依頼する。 */
import { Platform } from "react-native";
import type { UploadHistoryEntry } from "@/functions/upload/uploadHistory";
import type { UploadSettings } from "@/functions/upload/uploadSettings";

const GYAZO_IMAGE_PATH = /^\/([a-zA-Z0-9_-]{6,128})(?:\.[a-zA-Z0-9]+)?$/u;

/** 公式配信URLから画像IDを取得し、保存済みの削除IDがあれば一致も確認する。 */
function getGyazoImageId(entry: UploadHistoryEntry) {
  try {
    const url = new URL(entry.url);
    if (url.origin !== "https://i.gyazo.com" || url.username || url.password) return null;
    const imageId = GYAZO_IMAGE_PATH.exec(url.pathname)?.[1];
    if (!imageId || (entry.remoteDeleteKey !== undefined && entry.remoteDeleteKey !== imageId)) return null;
    return imageId;
  } catch {
    return null;
  }
}

/**
 * 現在の設定と履歴情報でアップロード先の実画像を削除できるか返す。
 * @param entry 削除候補の画像アップロード履歴。
 * @param settings アップロード先削除設定と認証情報。
 * @returns Gyazoの削除APIを安全に呼べる場合はtrue。
 */
export function canDeleteUploadedImage(entry: UploadHistoryEntry, settings: UploadSettings) {
  return (
    settings.deleteRemoteOnHistoryDelete &&
    entry.serviceId === "gyazo" &&
    entry.retentionUnknown !== true &&
    settings.gyazoAccessToken.trim().length > 0 &&
    getGyazoImageId(entry) !== null
  );
}

/**
 * 対応しているアップロード先から実画像を削除する。
 * @param entry 削除対象の画像アップロード履歴。
 * @param settings アップロード先削除設定と認証情報。
 * @returns 対応外または設定OFFならfalse、実画像を削除済みならtrue。
 * @throws 対応サービスへの削除要求が失敗した場合。
 */
export async function deleteUploadedImage(entry: UploadHistoryEntry, settings: UploadSettings) {
  if (!canDeleteUploadedImage(entry, settings)) return false;
  const imageId = getGyazoImageId(entry);
  if (!imageId) return false;

  const request = { method: "DELETE", credentials: "omit", redirect: "error" } as const;
  let response: Response;
  if (Platform.OS === "web") {
    const form = new FormData();
    form.append("credential", settings.gyazoAccessToken.trim());
    form.append("imageId", imageId);
    response = await fetch("/upload?service=gyazo", { ...request, body: form });
  } else {
    response = await fetch(`https://api.gyazo.com/api/images/${encodeURIComponent(imageId)}`, {
      ...request,
      headers: { Authorization: `Bearer ${settings.gyazoAccessToken.trim()}` },
    });
  }

  // 実画像が既に消えている場合も、履歴削除を再試行できるよう成功として扱う。
  if (!response.ok && response.status !== 404) throw new Error("Gyazoの画像を削除できませんでした");
  return true;
}
