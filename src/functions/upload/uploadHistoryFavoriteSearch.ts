/** 保存領域の更新を直列化し、同時操作による上書きを防ぐ。 */

import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  type FavoriteResponseSearch,
  getFavoriteResponseSearchKey,
  normalizeFavoriteResponseSearches,
} from "@/functions/common/favoriteSearch";
import { parseStoredSettingsJson } from "../common/parseStoredSettingsJson.ts";
import { createSerialTaskQueue } from "../common/serialTaskQueue.ts";

const enqueueMutation = createSerialTaskQueue();

const UPLOAD_HISTORY_FAVORITE_SEARCH_KEY = "upload-history-favorite-searches-v1";
const MAX_UPLOAD_HISTORY_FAVORITE_SEARCHES = 20;

/** 保存値をアップロード履歴で利用できるAND・OR検索だけへ正規化する。 */
function normalizeUploadHistoryFavoriteSearches(value: unknown) {
  return normalizeFavoriteResponseSearches(value)
    .filter((favorite) => !favorite.regexMode)
    .slice(-MAX_UPLOAD_HISTORY_FAVORITE_SEARCHES);
}

/** 端末に保存されたアップロード履歴のお気に入り検索を読み込む。 */
async function readUploadHistoryFavoriteSearches() {
  const raw = await AsyncStorage.getItem(UPLOAD_HISTORY_FAVORITE_SEARCH_KEY);
  if (raw === null) return [];
  return normalizeUploadHistoryFavoriteSearches(
    parseStoredSettingsJson(raw, "array", "アップロード履歴のお気に入り検索"),
  );
}

/** 先行する更新の確定を待ち、古い一覧を公開しない。キュー内の更新処理からは呼ばない。 */
export function loadUploadHistoryFavoriteSearches() {
  return enqueueMutation(readUploadHistoryFavoriteSearches);
}

/**
 * アップロード履歴のお気に入り検索を追加または削除する。
 * @param favorite 保存対象の検索語とAND・OR条件。
 * @param saved trueなら追加、falseなら削除。
 * @returns 保存後のお気に入り検索一覧。
 */
export async function setUploadHistoryFavoriteSearch(favorite: FavoriteResponseSearch, saved: boolean) {
  return enqueueMutation(async () => {
    const current = await readUploadHistoryFavoriteSearches();
    const favoriteKey = getFavoriteResponseSearchKey(favorite);
    const withoutTarget = current.filter((item) => getFavoriteResponseSearchKey(item) !== favoriteKey);
    const next = normalizeUploadHistoryFavoriteSearches(saved ? [...withoutTarget, favorite] : withoutTarget);
    if (next.length === 0) await AsyncStorage.removeItem(UPLOAD_HISTORY_FAVORITE_SEARCH_KEY);
    else await AsyncStorage.setItem(UPLOAD_HISTORY_FAVORITE_SEARCH_KEY, JSON.stringify(next));
    return next;
  });
}
