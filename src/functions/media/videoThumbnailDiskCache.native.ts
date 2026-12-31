/** 動画の静止サムネイルをJPEGで保存し、再生成と容量制限を管理する。 */
import { Directory, File, Paths } from "expo-file-system";
import { Image, type ImageRef } from "expo-image";
import { ImageManipulator, type ImageRef as ManipulatedImageRef, SaveFormat } from "expo-image-manipulator";
import type { VideoThumbnail } from "expo-video";
import { createSerialTaskQueue } from "@/functions/common/serialTaskQueue";
import { pruneDiskCacheDirectory } from "@/functions/media/diskCachePruning";
import { AUXILIARY_MEDIA_CACHE_ITEM_LIMITS } from "@/functions/media/mediaCacheLimits";
import { clearCacheDirectory } from "@/functions/media/mediaCacheOperations";
import { getActiveMediaCacheLimits } from "@/functions/media/mediaCacheRuntime";
import { getVideoThumbnailDiskFileName } from "@/functions/media/videoThumbnailDiskCacheKey";

export type CachedVideoThumbnailImage = ImageRef | VideoThumbnail;

const VIDEO_THUMBNAIL_DISK_CACHE_DIRECTORY = "video-thumbnails-v1";
const VIDEO_THUMBNAIL_JPEG_QUALITY = 0.86;
const videoThumbnailDirectory = new Directory(Paths.cache, VIDEO_THUMBNAIL_DISK_CACHE_DIRECTORY);
const enqueueWrite = createSerialTaskQueue();
const pendingWrites = new Map<string, object>();
let diskRevision = 0;

/** 動画サムネイル用ディレクトリを必要なときだけ作成する。 */
function ensureVideoThumbnailDirectory() {
  videoThumbnailDirectory.create({ idempotent: true, intermediates: true });
}

/** URL由来キャッシュキーに対応するJPEGファイルを返す。 */
function getVideoThumbnailFile(cacheKey: string) {
  return new File(videoThumbnailDirectory, getVideoThumbnailDiskFileName(cacheKey));
}

/** 指定動画のJPEGが端末キャッシュに残っているか同期判定する。 */
export function hasVideoThumbnailDiskCache(cacheKey: string) {
  return getVideoThumbnailFile(cacheKey).exists;
}

/** 起動時の容量と件数の規則に従い、直近のJPEGを残して整理する。 */
function pruneVideoThumbnailDiskCache(protectedUri: string) {
  pruneDiskCacheDirectory(
    videoThumbnailDirectory,
    {
      maximumBytes: getActiveMediaCacheLimits().videoThumbnailMb * 1024 * 1024,
      maximumEntries: AUXILIARY_MEDIA_CACHE_ITEM_LIMITS.videoThumbnail,
      protectedUri,
    },
    (entry): entry is File => entry instanceof File,
  );
}

/** 端末キャッシュ済みJPEGをデコード済み画像参照として読み込む。 */
export async function readVideoThumbnailDiskCache(cacheKey: string): Promise<ImageRef | null> {
  const cachedFile = getVideoThumbnailFile(cacheKey);
  if (!cachedFile.exists) return null;
  const revisionAtRead = diskRevision;
  try {
    return await Image.loadAsync(cachedFile.uri);
  } catch {
    // デコードを待つ間に置き換えられたJPEGは削除しない。
    if (revisionAtRead !== diskRevision) return null;
    try {
      if (cachedFile.exists) cachedFile.delete();
    } catch {
      // 壊れたファイルを消せない場合も、動画からの再生成へ進める。
    }
    return null;
  }
}

/** ネイティブ画像参照をJPEGへ変換し、URLに対応するファイルへ保存する。 */
async function writeVideoThumbnailDiskCacheFile(
  cacheKey: string,
  thumbnail: CachedVideoThumbnailImage,
  isCurrent: () => boolean,
) {
  const context = ImageManipulator.manipulate(thumbnail);
  let renderedImage: ManipulatedImageRef | null = null;
  let temporaryFile: File | null = null;
  try {
    renderedImage = await context.renderAsync();
    const savedImage = await renderedImage.saveAsync({
      compress: VIDEO_THUMBNAIL_JPEG_QUALITY,
      format: SaveFormat.JPEG,
    });
    temporaryFile = new File(savedImage.uri);
    if (!isCurrent()) return;
    ensureVideoThumbnailDirectory();
    const cachedFile = getVideoThumbnailFile(cacheKey);
    // JPEGは同じキャッシュ領域で生成済み。世代確認とファイル移動の間に削除を挟ませない。
    diskRevision += 1;
    temporaryFile.moveSync(cachedFile, { overwrite: true });
    temporaryFile = null;
    try {
      pruneVideoThumbnailDiskCache(cachedFile.uri);
    } catch {
      // 保存は完了しているため、整理だけ次回へ送る。
    }
  } finally {
    renderedImage?.release();
    context.release();
    try {
      if (temporaryFile?.exists) temporaryFile.delete();
    } catch {
      // 変換途中で一時ファイルが作られなかった場合は何もしない。
    }
  }
}

/**
 * 生成画像の変換を直列化し、複数動画の同時JPEGエンコードによる一時的なメモリ増加を避ける。
 * @param cacheKey 再取得クエリを除いた動画URL由来キー。
 * @param thumbnail expo-videoまたはexpo-imageが返したネイティブ画像参照。
 */
export function writeVideoThumbnailDiskCache(cacheKey: string, thumbnail: CachedVideoThumbnailImage) {
  const request = {};
  pendingWrites.set(cacheKey, request);
  const isCurrent = () => pendingWrites.get(cacheKey) === request;
  return enqueueWrite(async () => {
    if (!isCurrent()) return;
    try {
      await writeVideoThumbnailDiskCacheFile(cacheKey, thumbnail, isCurrent);
    } finally {
      if (isCurrent()) pendingWrites.delete(cacheKey);
    }
  });
}

/** 指定動画の端末キャッシュだけを削除し、長押し再取得で古いJPEGを使わせない。 */
export function invalidateVideoThumbnailDiskCache(cacheKey: string) {
  pendingWrites.delete(cacheKey);
  diskRevision += 1;
  const cachedFile = getVideoThumbnailFile(cacheKey);
  try {
    if (cachedFile.exists) cachedFile.delete();
  } catch {
    // 個別削除に失敗してもメモリを破棄し、次回の通常取得は継続する。
  }
}

/** 動画サムネイル専用ディレクトリを一括削除する。 */
export async function clearVideoThumbnailDiskCache() {
  pendingWrites.clear();
  diskRevision += 1;
  clearCacheDirectory(videoThumbnailDirectory, "動画サムネイル");
}

/** 判定処理がアプリ内のJPEGを直接参照するためのURI。 */
export function videoFrameUri(key: string) {
  const file = getVideoThumbnailFile(key);
  return file.exists ? file.uri : null;
}
