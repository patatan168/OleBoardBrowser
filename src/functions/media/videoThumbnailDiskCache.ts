import type { ImageRef } from "expo-image";
import type { VideoThumbnail } from "expo-video";

export type CachedVideoThumbnailImage = ImageRef | VideoThumbnail;

/** Web/未知プラットフォームでは動画サムネイルを端末キャッシュ済みと判定しない。 */
export function hasVideoThumbnailDiskCache(_cacheKey: string) {
  return false;
}

/** Web/未知プラットフォームでは動画サムネイルの端末キャッシュを読み込まない。 */
export async function readVideoThumbnailDiskCache(_cacheKey: string): Promise<ImageRef | null> {
  return null;
}

/** Web/未知プラットフォームでは生成済み動画サムネイルを端末へ保存しない。 */
export async function writeVideoThumbnailDiskCache(_cacheKey: string, _thumbnail: CachedVideoThumbnailImage) {}

/** Web/未知プラットフォームでは動画サムネイルの個別キャッシュを削除しない。 */
export function invalidateVideoThumbnailDiskCache(_cacheKey: string) {}

/** Web/未知プラットフォームでは動画サムネイルの端末キャッシュを削除しない。 */
export async function clearVideoThumbnailDiskCache() {}

/** ネイティブJPEGを持たない環境では判定用ファイルなし。 */
export function videoFrameUri(_key: string): string | null {
  return null;
}
