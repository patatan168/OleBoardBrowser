const VIDEO_THUMBNAIL_DISK_CACHE_VERSION = 1;
const FNV_PRIME = 0x01000193;

/** URL由来キーを、ファイル名として安全な32bitハッシュへ変換する。 */
function hashCacheKey(cacheKey: string, seed: number) {
  let hash = seed;
  for (let index = 0; index < cacheKey.length; index += 1) {
    hash ^= cacheKey.charCodeAt(index);
    hash = Math.imul(hash, FNV_PRIME);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/** 動画URLのキャッシュキーから、衝突しにくい固定長JPEGファイル名を返す。 */
export function getVideoThumbnailDiskFileName(cacheKey: string) {
  const primaryHash = hashCacheKey(cacheKey, 0x811c9dc5);
  const secondaryHash = hashCacheKey(cacheKey, 0x9e3779b9);
  return `v${VIDEO_THUMBNAIL_DISK_CACHE_VERSION}-${primaryHash}-${secondaryHash}-${cacheKey.length.toString(36)}.jpg`;
}
