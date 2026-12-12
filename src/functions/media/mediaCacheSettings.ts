/** 端末ごとのメディアキャッシュ容量を保存する。反映は次のアプリ起動時に行う。 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  MEDIA_CACHE_STORAGE,
  type MediaCacheLimits,
  normalizeMediaCacheLimits,
} from "@/functions/media/mediaCacheLimits";

/** 保存済みの容量を読み込み、未保存・JSON破損時は種類ごとの既定値を返す。 */
export async function loadMediaCacheLimits(): Promise<MediaCacheLimits> {
  const stored = await AsyncStorage.getItem(MEDIA_CACHE_STORAGE.asyncStorageKey);
  try {
    return normalizeMediaCacheLimits(stored ? JSON.parse(stored) : null);
  } catch {
    return normalizeMediaCacheLimits(null);
  }
}

/** 次回起動で使用する容量を保存する。現在利用中のキャッシュには触れない。 */
export async function saveMediaCacheLimits(limits: MediaCacheLimits): Promise<void> {
  await AsyncStorage.setItem(MEDIA_CACHE_STORAGE.asyncStorageKey, JSON.stringify(normalizeMediaCacheLimits(limits)));
}
