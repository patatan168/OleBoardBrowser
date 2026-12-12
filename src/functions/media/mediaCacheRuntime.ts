/** 起動時に容量を一度だけ読み込み、表示中のキャッシュへ安定した上限を提供する。 */
import { DEFAULT_MEDIA_CACHE_LIMITS, type MediaCacheLimits } from "@/functions/media/mediaCacheLimits";
import { loadMediaCacheLimits } from "@/functions/media/mediaCacheSettings";

let activeLimits: Readonly<MediaCacheLimits> = DEFAULT_MEDIA_CACHE_LIMITS;
let loading: Promise<Readonly<MediaCacheLimits>> | null = null;

/** 同じプロセスでは保存後も変更せず、起動時点の容量を共有する。 */
export function loadActiveMediaCacheLimits(): Promise<Readonly<MediaCacheLimits>> {
  loading ??= loadMediaCacheLimits().then((limits) => {
    activeLimits = Object.freeze({ ...limits });
    return activeLimits;
  });
  return loading;
}

/** キャッシュ整理中に追加のストレージ読み込みを行わず、起動時の容量を返す。 */
export function getActiveMediaCacheLimits(): Readonly<MediaCacheLimits> {
  return activeLimits;
}
