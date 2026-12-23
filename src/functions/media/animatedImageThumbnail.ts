import { File, Paths } from "expo-file-system";
import { Image, type ImageSource } from "expo-image";
import { ImageManipulator, type ImageRef as ManipulatedImageRef, SaveFormat } from "expo-image-manipulator";
import { Platform } from "react-native";
import { createGifThumbnailFile } from "@/functions/media/androidAnimatedImageDownload";
import {
  getAnimatedImageOriginalFileUri,
  waitForAnimatedImageViewerRelease,
} from "@/functions/media/animatedImageOriginalDiskCache";
import { shouldStopMediaAutoRetry } from "@/functions/media/mediaHttpFailure";
import { getMediaPreviewImageSource } from "@/functions/media/mediaPreviewCache";
import { isAnimatedImageUrl, isGifImageUrl } from "@/functions/media/mediaUrl";

const STATIC_THUMBNAIL_MAX_PIXELS = 512;
const STATIC_THUMBNAIL_CACHE_VERSION = 3;
const pendingStaticThumbnails = new Map<string, Promise<ImageSource | null>>();
let thumbnailSequence = 0;

/** 元の取得情報を保ったまま、静止サムネイル専用のキャッシュキーへ切り替える。 */
function withCacheKey(source: string | ImageSource, cacheKey: string): ImageSource {
  if (typeof source === "string") return { uri: source, cacheKey };
  return { ...source, cacheKey };
}

/** GIF/APNGの静止サムネイルを元画像キャッシュと衝突しないキーへ分離する。 */
export function getAnimatedImageThumbnailCacheKey(url: string) {
  return `${url}#ole-static-animated-thumbnail-v${STATIC_THUMBNAIL_CACHE_VERSION}-${STATIC_THUMBNAIL_MAX_PIXELS}`;
}

/** expo-imageの取得元から、ビューアと共通の原本キャッシュキーを得る。 */
function getOriginalCacheKey(source: string | ImageSource, url: string) {
  return typeof source === "string" ? source : (source.cacheKey ?? source.uri ?? url);
}

/** AndroidのUriとして扱えるよう、ネイティブキャッシュの絶対パスをfile URIへ直す。 */
function toLocalFileUri(path: string) {
  return path.startsWith("/") ? `file://${path}` : path;
}

/** ローカルGIF/APNGを先頭フレームの縮小PNGへ変換し、静止画キャッシュへ保存する。 */
async function writeStaticThumbnail(localSourceUri: string, cacheKey: string) {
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
    await Image.writeToCacheAsync(savedFile.uri, cacheKey);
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
async function writeRangedGifThumbnail(source: string | ImageSource, cacheKey: string) {
  const uri = typeof source === "string" ? source : source.uri;
  if (!uri || !/^https?:\/\//i.test(uri)) return false;
  thumbnailSequence += 1;
  const temporaryFile = new File(Paths.cache, `gif-thumbnail-${Date.now()}-${thumbnailSequence}.png`);
  try {
    const headers = typeof source === "string" ? undefined : source.headers;
    const created = await createGifThumbnailFile(uri, temporaryFile.uri, headers, STATIC_THUMBNAIL_MAX_PIXELS);
    if (!created || !temporaryFile.exists || temporaryFile.size <= 0) return false;
    await Image.writeToCacheAsync(temporaryFile.uri, cacheKey);
    return true;
  } finally {
    try {
      if (temporaryFile.exists) temporaryFile.delete();
    } catch {
      // 一時PNGが既に削除されていれば何もしない。
    }
  }
}

/** GIF/APNGの静止サムネイルを解決し、原本の取得に切り替えられる場合だけnullを返す。 */
async function resolveAnimatedImageThumbnail(url: string): Promise<ImageSource | null> {
  const source = getMediaPreviewImageSource(url);
  const cacheKey = getAnimatedImageThumbnailCacheKey(url);
  const cachedPath = await Image.getCachePathAsync(cacheKey).catch(() => null);
  if (cachedPath) return withCacheKey(source, cacheKey);

  const pending = pendingStaticThumbnails.get(cacheKey);
  if (pending) return pending;

  const generation = (async () => {
    try {
      if (Platform.OS === "android" && isGifImageUrl(url)) {
        return (await writeRangedGifThumbnail(source, cacheKey)) ? withCacheKey(source, cacheKey) : null;
      }

      const originalCacheKey = getOriginalCacheKey(source, url);
      const originalCachePath = await Image.getCachePathAsync(originalCacheKey).catch(() => null);
      if (originalCachePath) {
        await writeStaticThumbnail(toLocalFileUri(originalCachePath), cacheKey);
        return withCacheKey(source, cacheKey);
      }

      const originalFileUri = await getAnimatedImageOriginalFileUri(url);
      if (!originalFileUri) return null;
      await waitForAnimatedImageViewerRelease(url);

      // APNGなどはビューアと共用できるよう、加工前の原本も通常キーへ保存する。
      await Image.writeToCacheAsync(originalFileUri, originalCacheKey);
      await writeStaticThumbnail(originalFileUri, cacheKey);
      return withCacheKey(source, cacheKey);
    } catch (reason) {
      if (shouldStopMediaAutoRetry(reason)) throw reason;
      return null;
    }
  })().finally(() => {
    pendingStaticThumbnails.delete(cacheKey);
  });
  pendingStaticThumbnails.set(cacheKey, generation);
  return generation;
}

/**
 * 一覧用のGIF/APNGを最大512pxの先頭フレームへ変換し、端末の画像キャッシュへ保存する。
 * ビューアはこの経路を使わないため、元画像のアニメーション再生を維持する。
 * @param url 一覧に表示する画像URL。
 * @returns 静止キャッシュを参照する画像ソース。変換できない場合は元の画像ソース。
 */
export async function getAnimatedImageThumbnailSource(url: string): Promise<string | ImageSource> {
  const source = getMediaPreviewImageSource(url);
  if (Platform.OS === "web" || !isAnimatedImageUrl(url)) return source;
  return (await resolveAnimatedImageThumbnail(url)) ?? source;
}

/** ビュアーの読込中表示に使える静止フレームだけを返す。 */
export async function getAnimatedImagePlaceholderSource(url: string) {
  if (Platform.OS === "web" || !isAnimatedImageUrl(url)) return null;
  return resolveAnimatedImageThumbnail(url);
}
