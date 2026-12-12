/** AndroidではGlideの初期化前にも読めるネイティブ設定へ容量を保存する。 */
import { requireNativeModule } from "expo-modules-core";
import { type MediaCacheLimits, normalizeMediaCacheLimits } from "@/functions/media/mediaCacheLimits";

type NativeCacheSettings = {
  getLimitsAsync(): Promise<unknown>;
  setLimitsAsync(limits: MediaCacheLimits): Promise<void>;
};
const nativeModule = requireNativeModule<NativeCacheSettings>("MediaCacheSettings");

/** GlideとJSの両方が参照する、保存済みのメディア別容量を読み込む。 */
export async function loadMediaCacheLimits(): Promise<MediaCacheLimits> {
  return normalizeMediaCacheLimits(await nativeModule.getLimitsAsync());
}

/** 次回のプロセス起動で使用する容量をまとめて永続化する。 */
export async function saveMediaCacheLimits(limits: MediaCacheLimits): Promise<void> {
  await nativeModule.setLimitsAsync(normalizeMediaCacheLimits(limits));
}
