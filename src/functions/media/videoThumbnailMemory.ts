/** 動画サムネイルの共有参照と、再取得・一括削除をまたぐ生成結果の有効性を管理する。 */
import {
  type CachedVideoThumbnailImage,
  hasVideoThumbnailDiskCache,
  invalidateVideoThumbnailDiskCache,
  writeVideoThumbnailDiskCache,
} from "@/functions/media/videoThumbnailDiskCache";

const VIDEO_THUMBNAIL_MEMORY_CACHE_LIMIT = 24;

type CachedVideoThumbnail = { evicted: boolean; thumbnail: CachedVideoThumbnailImage; viewers: number };
type VideoThumbnailGeneration = { cache: number; key: number };
export type VideoThumbnailHandle = { release: () => void; thumbnail: CachedVideoThumbnailImage };

const videoThumbnailCache = new Map<string, CachedVideoThumbnail>();
const videoThumbnailKeyGenerations = new Map<string, number>();
const pendingVideoThumbnailDiskWrites = new Set<Promise<void>>();
let videoThumbnailMemoryGeneration = 0;

/** 再取得用クエリを除き、同じ動画を共有するメモリキャッシュキーを作成する。 */
export function getVideoThumbnailCacheKey(url: string) {
  try {
    const parsed = new URL(url);
    parsed.searchParams.delete("ole_preview_reload");
    return parsed.toString();
  } catch {
    return url.replace(/([?&])ole_preview_reload=[^&]*(&?)/u, (_match, prefix: string, suffix: string) =>
      prefix === "?" && suffix ? "?" : suffix ? prefix : "",
    );
  }
}

/** 利用中でない古い動画サムネイルから解放し、デコード済み画像の保持量を制限する。 */
function pruneVideoThumbnailCache(protectedKey?: string) {
  while (videoThumbnailCache.size > VIDEO_THUMBNAIL_MEMORY_CACHE_LIMIT) {
    let removed = false;
    for (const [cacheKey, entry] of videoThumbnailCache) {
      if (cacheKey === protectedKey || entry.viewers > 0) continue;
      videoThumbnailCache.delete(cacheKey);
      entry.evicted = true;
      entry.thumbnail.release();
      removed = true;
      break;
    }
    if (!removed) return;
  }
}

/** 生成済み動画サムネイルをLRUへ登録し、使用中の旧参照は利用終了まで保持する。 */
export function rememberVideoThumbnail(
  cacheKey: string,
  thumbnail: CachedVideoThumbnailImage,
  expectedGeneration: VideoThumbnailGeneration,
) {
  if (!isVideoThumbnailMemoryGenerationCurrent(cacheKey, expectedGeneration)) return false;
  const previous = videoThumbnailCache.get(cacheKey);
  if (previous) {
    videoThumbnailCache.delete(cacheKey);
    previous.evicted = true;
    if (previous.viewers === 0) previous.thumbnail.release();
  }
  videoThumbnailCache.set(cacheKey, { evicted: false, thumbnail, viewers: 0 });
  pruneVideoThumbnailCache(cacheKey);
  return true;
}

/** 生成開始後のバックグラウンド解放を検出する世代番号を返す。 */
export function getVideoThumbnailMemoryGeneration(cacheKey: string): VideoThumbnailGeneration {
  return {
    cache: videoThumbnailMemoryGeneration,
    key: videoThumbnailKeyGenerations.get(cacheKey) ?? 0,
  };
}

/** URLごとの再取得や一括削除をまたいだ生成要求かを判定する。 */
export function isVideoThumbnailMemoryGenerationCurrent(cacheKey: string, generation: VideoThumbnailGeneration) {
  return (
    generation.cache === videoThumbnailMemoryGeneration &&
    generation.key === (videoThumbnailKeyGenerations.get(cacheKey) ?? 0)
  );
}

/** メモリ上の参照を保持したままJPEG保存を開始し、完了後に参照を解放する。 */
export function persistVideoThumbnail(cacheKey: string) {
  const cached = acquireVideoThumbnail(cacheKey);
  if (!cached) return;
  let trackedWrite: Promise<void>;
  trackedWrite = writeVideoThumbnailDiskCache(cacheKey, cached.thumbnail)
    .catch(() => undefined)
    .finally(() => {
      cached.release();
      pendingVideoThumbnailDiskWrites.delete(trackedWrite);
    });
  pendingVideoThumbnailDiskWrites.add(trackedWrite);
}

/** 一括削除前に、開始済みの動画サムネイル保存が終わるまで待機する。 */
export async function waitForVideoThumbnailDiskWrites() {
  while (pendingVideoThumbnailDiskWrites.size > 0) {
    await Promise.allSettled([...pendingVideoThumbnailDiskWrites]);
  }
}

/** 生成済み動画サムネイルを表示中だけ保持する参照として取得する。 */
export function acquireVideoThumbnail(cacheKey: string): VideoThumbnailHandle | null {
  const entry = videoThumbnailCache.get(cacheKey);
  if (!entry || entry.evicted) return null;
  videoThumbnailCache.delete(cacheKey);
  videoThumbnailCache.set(cacheKey, entry);
  entry.viewers += 1;
  let released = false;
  return {
    thumbnail: entry.thumbnail,
    release: () => {
      if (released) return;
      released = true;
      entry.viewers = Math.max(0, entry.viewers - 1);
      if (entry.evicted && entry.viewers === 0) entry.thumbnail.release();
      else pruneVideoThumbnailCache();
    },
  };
}

/** 長押し再取得前に基準URLの古い動画サムネイルをLRUから外す。 */
export function invalidateVideoThumbnail(url: string) {
  const cacheKey = getVideoThumbnailCacheKey(url);
  videoThumbnailKeyGenerations.set(cacheKey, (videoThumbnailKeyGenerations.get(cacheKey) ?? 0) + 1);
  invalidateVideoThumbnailDiskCache(cacheKey);
  const entry = videoThumbnailCache.get(cacheKey);
  if (!entry) return;
  videoThumbnailCache.delete(cacheKey);
  entry.evicted = true;
  if (entry.viewers === 0) entry.thumbnail.release();
}

/** このプロセスのメモリに生成済み動画サムネイルがあるか同期判定する。 */
export function hasVideoThumbnailMemoryCache(url: string) {
  return videoThumbnailCache.has(getVideoThumbnailCacheKey(url));
}

/** メモリまたは端末JPEGに動画サムネイルがあり、通信なしで表示できるか同期判定する。 */
export function hasVideoThumbnailCache(url: string) {
  const cacheKey = getVideoThumbnailCacheKey(url);
  return videoThumbnailCache.has(cacheKey) || hasVideoThumbnailDiskCache(cacheKey);
}

/** 全参照をLRUから外し、表示終了後に使用中参照も解放する。 */
function evictVideoThumbnailMemoryCache() {
  for (const entry of videoThumbnailCache.values()) {
    entry.evicted = true;
    if (entry.viewers === 0) entry.thumbnail.release();
  }
  videoThumbnailCache.clear();
}

/** バックグラウンド移行時に生成済み参照だけを解放し、進行中の表示は完了可能にする。 */
export function releaseVideoThumbnailRuntimeMemory() {
  evictVideoThumbnailMemoryCache();
}

/** 明示的な一括削除時は進行中世代も失効させ、完了後の再挿入を防ぐ。 */
export function clearVideoThumbnailMemoryCache() {
  videoThumbnailMemoryGeneration += 1;
  videoThumbnailKeyGenerations.clear();
  evictVideoThumbnailMemoryCache();
}
