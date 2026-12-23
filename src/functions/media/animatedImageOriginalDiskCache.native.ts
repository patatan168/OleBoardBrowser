/** アニメーション画像の原本を容量・件数の上限付きで保持する。 */
import { Directory, File, Paths } from "expo-file-system";
import { downloadAnimatedImageFileHttp1 } from "@/functions/media/androidAnimatedImageDownload";
import { pruneDiskCacheDirectory } from "@/functions/media/diskCachePruning";
import { downloadMediaFile } from "@/functions/media/downloadMediaFile";
import { AUXILIARY_MEDIA_CACHE_ITEM_LIMITS } from "@/functions/media/mediaCacheLimits";
import { clearCacheDirectory } from "@/functions/media/mediaCacheOperations";
import { getActiveMediaCacheLimits } from "@/functions/media/mediaCacheRuntime";
import { shouldStopMediaAutoRetry } from "@/functions/media/mediaHttpFailure";
import { getMediaImageSource } from "@/functions/media/mediaRequestUrl";
import { getResponseLayoutTestMedia } from "@/functions/thread/responseLayoutTestMediaRegistry";

const CACHE_DIRECTORY_NAME = "animated-image-originals-v1";
const cacheDirectory = new Directory(Paths.cache, CACHE_DIRECTORY_NAME);
const pendingDownloads = new Map<string, Promise<string | null>>();
const activeViewerCounts = new Map<string, number>();
const viewerReleaseWaiters = new Map<string, Set<() => void>>();
let cacheGeneration = 0;
let downloadSequence = 0;

/** URLを短い固定長ファイル名へ変換する。 */
function hashUrl(url: string) {
  let left = 0x811c9dc5;
  let right = 0x9e3779b9;
  for (let index = 0; index < url.length; index += 1) {
    const code = url.charCodeAt(index);
    left = Math.imul(left ^ code, 0x01000193);
    right = Math.imul(right ^ code, 0x85ebca6b) ^ (right >>> 13);
  }
  return `${(left >>> 0).toString(16).padStart(8, "0")}${(right >>> 0).toString(16).padStart(8, "0")}`;
}

/** 画像形式判定用の拡張子だけを安全に引き継ぐ。 */
function getExtension(url: string) {
  try {
    return new URL(url).pathname.match(/\.[a-zA-Z0-9]{1,8}$/)?.[0].toLowerCase() ?? ".image";
  } catch {
    return ".image";
  }
}

function getCacheFile(url: string) {
  return new File(cacheDirectory, `${hashUrl(url)}${getExtension(url)}`);
}

/** 保存済みのアニメーション画像原本だけを返し、通信は開始しない。 */
export function getCachedAnimatedImageOriginalFileUri(url: string) {
  const testUri = getResponseLayoutTestMedia(url)?.uri;
  if (testUri?.startsWith("file://")) return testUri;
  const cachedFile = getCacheFile(url);
  if (!cachedFile.exists || cachedFile.size <= 0) return null;
  try {
    pruneCache(cachedFile.uri);
  } catch {
    // キャッシュ命中は維持し、整理だけ次回へ送る。
  }
  return cachedFile.uri;
}

/** 初回ストリームを原本キャッシュへ同時保存するためのfile URIを返す。 */
export function getAnimatedImageOriginalCacheTargetUri(url: string) {
  cacheDirectory.create({ idempotent: true, intermediates: true });
  return getCacheFile(url).uri;
}

/** AndroidではHTTP/1.1固定、その他では通常ストリームで原本を取得する。 */
async function downloadOriginal(uri: string, headers: Record<string, string> | undefined, destination: File) {
  const downloadedNatively = await downloadAnimatedImageFileHttp1(uri, destination.uri, headers).catch((reason) => {
    if (shouldStopMediaAutoRetry(reason)) throw reason;
    return false;
  });
  if (downloadedNatively) return destination;
  return downloadMediaFile(uri, destination, headers);
}

/** 起動時の容量と件数の規則に従い、直近の原本を残して整理する。 */
function pruneCache(protectedUri: string) {
  pruneDiskCacheDirectory(
    cacheDirectory,
    {
      maximumBytes: getActiveMediaCacheLimits().animatedOriginalMb * 1024 * 1024,
      maximumEntries: AUXILIARY_MEDIA_CACHE_ITEM_LIMITS.animatedOriginal,
      protectedUri,
    },
    (entry): entry is File => entry instanceof File && !entry.name.endsWith(".part"),
  );
}

/**
 * GIF/APNG/WebP/AVIF原本をストリーミングで専用キャッシュへ保存し、同一URLの取得を共有する。
 * @param url アニメーション画像のURL。
 * @returns OSデコーダーへ渡せるfile URI。代替手段を試せる失敗ではnull。
 * @throws 自動再試行を止めるHTTP応答の場合は元のエラーを通知する。
 */
export function getAnimatedImageOriginalFileUri(url: string): Promise<string | null> {
  const cachedUri = getCachedAnimatedImageOriginalFileUri(url);
  if (cachedUri) return Promise.resolve(cachedUri);
  const cachedFile = getCacheFile(url);
  const existing = pendingDownloads.get(url);
  if (existing) return existing;

  const generation = cacheGeneration;
  const download = (async () => {
    const source = getMediaImageSource(url);
    const uri = typeof source === "string" ? source : source.uri;
    if (!uri || !/^https?:\/\//i.test(uri)) return null;
    cacheDirectory.create({ idempotent: true, intermediates: true });
    downloadSequence += 1;
    const temporaryFile = new File(cacheDirectory, `${hashUrl(url)}-${Date.now()}-${downloadSequence}.part`);
    let moved = false;
    try {
      const headers = typeof source === "string" ? undefined : source.headers;
      const downloadedFile = await downloadOriginal(uri, headers, temporaryFile);
      if (generation !== cacheGeneration || downloadedFile.size <= 0) return null;
      // 同じディレクトリ内の移動を同期し、世代確認との間に一括削除を挟ませない。
      downloadedFile.moveSync(cachedFile, { overwrite: true });
      moved = true;
      try {
        pruneCache(cachedFile.uri);
      } catch {
        // 原本保存は完了しているため、整理だけ次回へ送る。
      }
      return cachedFile.uri;
    } catch (reason) {
      if (shouldStopMediaAutoRetry(reason)) throw reason;
      return null;
    } finally {
      try {
        // ネイティブ取得では移動と同時に一時File参照のURIも確定先へ変わる。
        if (!moved && temporaryFile.exists) temporaryFile.delete();
      } catch {
        // 取得失敗時に一時ファイルが残っていなければ何もしない。
      }
    }
  })().finally(() => {
    if (pendingDownloads.get(url) === download) pendingDownloads.delete(url);
  });
  pendingDownloads.set(url, download);
  return download;
}

/** ビュアー利用数を増やして原本取得を開始する。 */
export function acquireAnimatedImageOriginalFileUri(url: string) {
  activeViewerCounts.set(url, (activeViewerCounts.get(url) ?? 0) + 1);
  return getAnimatedImageOriginalFileUri(url);
}

/** ビュアー利用を終了し、待機中の静止サムネイル生成を再開する。 */
export function releaseAnimatedImageOriginalFileUri(url: string) {
  const nextCount = Math.max(0, (activeViewerCounts.get(url) ?? 0) - 1);
  if (nextCount > 0) {
    activeViewerCounts.set(url, nextCount);
    return;
  }
  activeViewerCounts.delete(url);
  const waiters = viewerReleaseWaiters.get(url);
  viewerReleaseWaiters.delete(url);
  waiters?.forEach((resolve) => {
    resolve();
  });
}

/** ビュアーが開いた直後は静止フレーム生成を止め、デコード資源を競合させない。 */
export async function waitForAnimatedImageViewerRelease(url: string) {
  await new Promise((resolve) => setTimeout(resolve, 80));
  if ((activeViewerCounts.get(url) ?? 0) === 0) return;
  await new Promise<void>((resolve) => {
    const waiters = viewerReleaseWaiters.get(url) ?? new Set<() => void>();
    waiters.add(resolve);
    viewerReleaseWaiters.set(url, waiters);
  });
}

/** 専用原本キャッシュを無効化し、進行中取得の完了結果も破棄させる。 */
export async function clearAnimatedImageOriginalDiskCache() {
  cacheGeneration += 1;
  pendingDownloads.clear();
  clearCacheDirectory(cacheDirectory, "アニメーション原本");
}
