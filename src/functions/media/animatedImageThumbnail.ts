import { File, Paths } from "expo-file-system";
import { Image, type ImageSource } from "expo-image";
import { ImageManipulator, type ImageRef as ManipulatedImageRef, SaveFormat } from "expo-image-manipulator";
import { Platform } from "react-native";
import { createGifThumbnailFile } from "@/functions/media/androidAnimatedImageDownload";
import { getAnimatedImageOriginalFileUri } from "@/functions/media/animatedImageOriginalDiskCache";
import { shouldStopMediaAutoRetry } from "@/functions/media/mediaHttpFailure";
import { getMediaPreviewImageSource } from "@/functions/media/mediaPreviewCache";
import { getExplicitAnimationFormat } from "@/functions/media/mediaUrl";
import {
  getAnimatedImageThumbnailCacheKey,
  getImageCacheKey,
  STATIC_THUMBNAIL_MAX_PIXELS,
  toLocalFileUri,
  withImageCacheKey,
} from "./imageCacheSource";
import { saveImageCacheEntry, thumbnailReads } from "./imageCacheTasks";

export { getAnimatedImageThumbnailCacheKey } from "./imageCacheSource";

let thumbnailSequence = 0;

/** ローカルGIF/APNGを先頭フレームの縮小PNGへ変換し、静止画キャッシュへ保存する。 */
async function writeStaticThumbnail(localSourceUri: string, cacheKey: string, current: () => boolean) {
  const sourceContext = ImageManipulator.manipulate(localSourceUri);
  let sourceImage: ManipulatedImageRef | null = null;
  let resizeContext: ReturnType<typeof ImageManipulator.manipulate> | null = null;
  let resizedImage: ManipulatedImageRef | null = null;
  let savedFile: File | null = null;
  try {
    sourceImage = await sourceContext.renderAsync();
    const longestSide = Math.max(sourceImage.width, sourceImage.height);
    let imageToSave = sourceImage;
    if (longestSide > STATIC_THUMBNAIL_MAX_PIXELS) {
      resizeContext = ImageManipulator.manipulate(sourceImage);
      resizeContext.resize(
        sourceImage.width >= sourceImage.height
          ? { width: STATIC_THUMBNAIL_MAX_PIXELS }
          : { height: STATIC_THUMBNAIL_MAX_PIXELS },
      );
      resizedImage = await resizeContext.renderAsync();
      imageToSave = resizedImage;
    }
    const savedImage = await imageToSave.saveAsync({ format: SaveFormat.PNG });
    savedFile = new File(savedImage.uri);
    await saveImageCacheEntry(savedFile.uri, cacheKey, current);
  } finally {
    resizedImage?.release();
    resizeContext?.release();
    sourceImage?.release();
    sourceContext.release();
    try {
      if (savedFile?.exists) savedFile.delete();
    } catch {
      // 変換途中で一時PNGが作られなかった場合は何もしない。
    }
  }
}

/** AndroidではGIF全体を取得せず、最初のフレームだけを静止キャッシュへ保存する。 */
async function writeRangedGifThumbnail(source: string | ImageSource, cacheKey: string, current: () => boolean) {
  const uri = typeof source === "string" ? source : source.uri;
  if (!uri || !/^https?:\/\//i.test(uri)) return false;
  thumbnailSequence += 1;
  const temporaryFile = new File(Paths.cache, `gif-thumbnail-${Date.now()}-${thumbnailSequence}.png`);
  try {
    const headers = typeof source === "string" ? undefined : source.headers;
    const created = await createGifThumbnailFile(uri, temporaryFile.uri, headers, STATIC_THUMBNAIL_MAX_PIXELS);
    if (!created || !temporaryFile.exists || temporaryFile.size <= 0) return false;
    await saveImageCacheEntry(temporaryFile.uri, cacheKey, current);
    return true;
  } finally {
    try {
      if (temporaryFile.exists) temporaryFile.delete();
    } catch {
      // 一時PNGが既に削除されていれば何もしない。
    }
  }
}

/** 一覧とビューアーの同時要求で、ディスク照会から静止画生成までを共有する。 */
function resolveAnimatedImageThumbnail(url: string, source: string | ImageSource): Promise<ImageSource | null> {
  const format = getExplicitAnimationFormat(url);
  if (!format) return Promise.resolve(null);
  const originalCacheKey = getImageCacheKey(source, url);
  const cacheKey = getAnimatedImageThumbnailCacheKey(originalCacheKey);
  return thumbnailReads.read(cacheKey, async (current) => {
    if (!current()) return null;
    try {
      const cachedPath = await Image.getCachePathAsync(cacheKey).catch(() => null);
      if (!current()) return null;
      if (cachedPath) return withImageCacheKey(source, cacheKey);
      const repaired = typeof source !== "string" && source.cacheKey != null && source.cacheKey !== source.uri;
      if (!repaired && Platform.OS === "android" && format === "gif") {
        return (await writeRangedGifThumbnail(source, cacheKey, current)) ? withImageCacheKey(source, cacheKey) : null;
      }

      const originalCachePath = await Image.getCachePathAsync(originalCacheKey).catch(() => null);
      if (!current()) return null;
      if (originalCachePath) {
        await writeStaticThumbnail(toLocalFileUri(originalCachePath), cacheKey, current);
        return withImageCacheKey(source, cacheKey);
      }

      if (repaired) return null;
      const originalFileUri = await getAnimatedImageOriginalFileUri(url);
      if (!originalFileUri || !current()) return null;

      // APNGなどはビューアと共用できるよう、加工前の原本も通常キーへ保存する。
      await saveImageCacheEntry(originalFileUri, originalCacheKey, current);
      if (current()) await writeStaticThumbnail(originalFileUri, cacheKey, current);
      return withImageCacheKey(source, cacheKey);
    } catch (reason) {
      if (current() && shouldStopMediaAutoRetry(reason)) throw reason;
      return null;
    }
  });
}

/**
 * 一覧用のGIF/APNGを最大512pxの先頭フレームへ変換し、端末の画像キャッシュへ保存する。
 * ビューアはこの経路を使わないため、元画像のアニメーション再生を維持する。
 * @param url 一覧に表示する画像URL。
 * @returns 静止キャッシュを参照する画像ソース。変換できない場合は元の画像ソース。
 */
export async function getAnimatedImageThumbnailSource(url: string): Promise<string | ImageSource> {
  const source = getMediaPreviewImageSource(url);
  if (Platform.OS === "web") return source;
  return (await resolveAnimatedImageThumbnail(url, source)) ?? source;
}

/** ビュアーの読込中表示に使える静止フレームだけを返す。 */
export async function getAnimatedImagePlaceholderSource(url: string) {
  if (Platform.OS === "web") return null;
  return resolveAnimatedImageThumbnail(url, getMediaPreviewImageSource(url));
}
