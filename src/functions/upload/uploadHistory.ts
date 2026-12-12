/** アップロード履歴の保存・期限管理・復元を扱う。 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { createImportedUploadHistoryEntry } from "@/functions/upload/uploadHistoryImport";
import { normalizeUploadHistoryTitle } from "@/functions/upload/uploadHistoryTitle";
import { parseStoredSettingsJson } from "../common/parseStoredSettingsJson.ts";
import { createSerialTaskQueue } from "../common/serialTaskQueue.ts";
import { normalizeUploadHistory, type UploadHistoryEntry } from "./uploadHistoryNormalization";

export { normalizeUploadHistory, type UploadHistoryEntry } from "./uploadHistoryNormalization";

const enqueueMutation = createSerialTaskQueue();

const HISTORY_KEY = "image-upload-history-v1";

/** 端末に保存された画像・動画アップロード履歴を読み込む。 */
async function readUploadHistory() {
  const value = await AsyncStorage.getItem(HISTORY_KEY);
  if (value === null) return [];
  return normalizeUploadHistory(parseStoredSettingsJson(value, "array", "アップロード履歴"));
}

/** 先行する更新の確定を待ち、古い一覧を公開しない。キュー内の更新処理からは呼ばない。 */
export function loadUploadHistory() {
  return enqueueMutation(readUploadHistory);
}

/** 成功した複数のアップロードをまとめて履歴の先頭へ保存する。 */
export async function recordUploads(entries: readonly UploadHistoryEntry[]) {
  return enqueueMutation(async () => {
    const current = await readUploadHistory();
    const uploadedUrls = new Set(entries.map((entry) => entry.url));
    const next = normalizeUploadHistory([...entries, ...current.filter((item) => !uploadedUrls.has(item.url))]);
    await AsyncStorage.setItem(HISTORY_KEY, JSON.stringify(next));
    return next;
  });
}

/** 成功したアップロード1件を履歴の先頭へ保存する。 */
export async function recordUpload(entry: UploadHistoryEntry) {
  return recordUploads([entry]);
}

/** 他者が公開したHTTPS画像URLと任意タイトルを、期限不明の履歴として端末へ追加する。 */
export async function importUploadHistoryUrl(url: string, title = "") {
  return enqueueMutation(async () => {
    const imported = createImportedUploadHistoryEntry(url, Date.now(), title);
    const current = await readUploadHistory();
    if (current.some((entry) => entry.url === imported.url)) return current;
    const next = normalizeUploadHistory([imported, ...current]);
    await AsyncStorage.setItem(HISTORY_KEY, JSON.stringify(next));
    return next;
  });
}

/**
 * 指定URLのアップロード履歴へ任意タイトルを保存する。空欄では元ファイル名表示へ戻す。
 * @param url タイトルを変更する履歴URL。
 * @param title 利用者が入力したタイトル。
 * @returns タイトル更新後のアップロード履歴。
 */
export async function updateUploadHistoryTitle(url: string, title: string) {
  return enqueueMutation(async () => {
    const current = await readUploadHistory();
    const target = current.find((entry) => entry.url === url);
    if (!target) return current;
    const normalizedTitle = normalizeUploadHistoryTitle(title);
    if (target.title === normalizedTitle) return current;
    const next = current.map((entry) => (entry.url === url ? { ...entry, title: normalizedTitle } : entry));
    await AsyncStorage.setItem(HISTORY_KEY, JSON.stringify(next));
    return next;
  });
}

/**
 * 指定URLに一致するアップロード履歴を端末から削除する。
 * @param url 削除対象のアップロード先URL。
 * @returns 削除後のアップロード履歴。
 */
export async function removeUploadHistoryEntry(url: string) {
  return removeUploadHistoryEntries([url]);
}

/**
 * 指定URL群に一致するアップロード履歴を端末から削除する。
 * @param urls 削除対象のアップロード先URL。
 * @returns 削除後のアップロード履歴。
 */
export async function removeUploadHistoryEntries(urls: readonly string[]) {
  return enqueueMutation(async () => {
    const current = await readUploadHistory();
    const removedUrls = new Set(urls);
    const next = current.filter((item) => !removedUrls.has(item.url));
    if (next.length === 0) await AsyncStorage.removeItem(HISTORY_KEY);
    else await AsyncStorage.setItem(HISTORY_KEY, JSON.stringify(next));
    return next;
  });
}

/** 画像・動画アップロード履歴だけを端末から消去する。 */
export async function clearUploadHistory() {
  return enqueueMutation(async () => {
    await AsyncStorage.removeItem(HISTORY_KEY);
  });
}

/** バックアップの履歴で端末内の一覧を置き換え、期限切れ項目を除く。 */
export async function replaceUploadHistory(entries: readonly UploadHistoryEntry[]): Promise<void> {
  return enqueueMutation(async () => {
    await AsyncStorage.setItem(HISTORY_KEY, JSON.stringify(normalizeUploadHistory(entries)));
  });
}
