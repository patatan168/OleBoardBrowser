/** 画像・動画の保存容量を設定し、キャッシュ修復と一括削除を管理する。 */

import AsyncStorage from "@react-native-async-storage/async-storage";
import { File, Paths } from "expo-file-system";
import { Image, type ImageSource } from "expo-image";
import { clearVideoCacheAsync, setVideoCacheSizeAsync } from "expo-video";
import { Platform } from "react-native";
import { createSerialTaskQueue } from "@/functions/common/serialTaskQueue";
import { createSharedInitialization } from "@/functions/common/sharedInitialization";
import { invalidateAnimatedImageFormats } from "@/functions/media/animatedImageFormatCache";
import { clearAnimatedImageOriginalDiskCache } from "@/functions/media/animatedImageOriginalDiskCache";
import { downloadMediaFile } from "@/functions/media/downloadMediaFile";
import { runCacheClearOperations } from "@/functions/media/mediaCacheOperations";
import { getActiveMediaCacheLimits, loadActiveMediaCacheLimits } from "@/functions/media/mediaCacheRuntime";
import type { MediaImageSizePolicy } from "@/functions/media/mediaImageSizePolicy";
import type { MediaPreviewCacheInfo } from "@/functions/media/mediaPreviewCache.types";
import { createMediaPreviewCacheState } from "@/functions/media/mediaPreviewCacheState";
import { clearMediaPreviewFailures } from "@/functions/media/mediaPreviewFailureMemory";
import { getMediaImageSource } from "@/functions/media/mediaRequestUrl";
import { clearVideoThumbnailDiskCache } from "@/functions/media/videoThumbnailDiskCache";
import {
  clearVideoThumbnailMemoryCache,
  releaseVideoThumbnailRuntimeMemory,
  waitForVideoThumbnailDiskWrites,
} from "@/functions/media/videoThumbnailMemory";

export { checksPreviewSizeOnDownload } from "@/functions/media/downloadMediaFile";
export type { MediaPreviewCacheInfo } from "@/functions/media/mediaPreviewCache.types";

const MEGABYTE = 1024 * 1024;
const IOS_NATIVE_MEMORY_CAPACITY_MB = 96;
const IOS_NATIVE_MEMORY_ITEM_LIMIT = 256;
const REPAIRED_CACHE_KEYS_STORAGE_KEY = "media-preview-repaired-cache-keys-v1";
const cacheState = createMediaPreviewCacheState();
const pendingCacheChecks = new Map<string, Promise<boolean>>();
const enqueueMappingSave = createSerialTaskQueue();

/** expo-imageへ渡す元の取得先とキャッシュキーを返す。 */
function getBaseImageSource(url: string) {
  const source = getMediaImageSource(url);
  const cacheKey = typeof source === "string" ? source : (source.cacheKey ?? source.uri ?? url);
  return { source, cacheKey };
}

/** 修復済みキーがあれば、取得URLを変えずにキャッシュキーだけ差し替える。 */
function applyRepairedCacheKey(source: string | ImageSource, repairedCacheKey: string): ImageSource {
  if (typeof source === "string") return { uri: source, cacheKey: repairedCacheKey };
  return { ...source, cacheKey: repairedCacheKey };
}

/** 永続化された修復キーを件数制限付きで読み込む。 */
async function loadRepairedCacheKeys() {
  const serialized = await AsyncStorage.getItem(REPAIRED_CACHE_KEYS_STORAGE_KEY);
  if (!serialized) return;
  cacheState.restoreMappings(JSON.parse(serialized));
}

/** 現在の修復キー対応表を直列化して保存する。 */
function enqueueRepairedCacheKeysSave() {
  const snapshot = cacheState.serializeMappings();
  return enqueueMappingSave(() => AsyncStorage.setItem(REPAIRED_CACHE_KEYS_STORAGE_KEY, snapshot));
}

/** 一時ファイルへ元画像の拡張子を引き継ぎ、GIFなどの形式判定を保つ。 */
function getTemporaryImageExtension(uri: string) {
  try {
    const extension = new URL(uri).pathname.match(/\.[a-zA-Z0-9]{1,8}$/)?.[0];
    return extension?.toLowerCase() ?? ".image";
  } catch {
    return ".image";
  }
}

/** expo-imageが現在使うネイティブキャッシュキーを返す。 */
function getNativeCacheKey(url: string) {
  const { cacheKey } = getBaseImageSource(url);
  return cacheState.getEffectiveKey(cacheKey);
}

/**
 * 修復済みキャッシュがある場合は、元URLを維持したままそのキーを参照する画像ソースを返す。
 * @param url 画像の直接参照URL。
 * @returns expo-imageのsourceへ渡す取得元。
 */
export function getMediaPreviewImageSource(url: string): string | ImageSource {
  const { source, cacheKey } = getBaseImageSource(url);
  const effectiveKey = cacheState.getEffectiveKey(cacheKey);
  return effectiveKey === cacheKey ? source : applyRepairedCacheKey(source, effectiveKey);
}

/** Android標準デコーダーへ渡せる、アプリ内画像キャッシュのfile URIを返す。 */
export async function getMediaPreviewCacheFileUri(url: string) {
  const cachePath = await Image.getCachePathAsync(getNativeCacheKey(url)).catch(() => null);
  if (!cachePath) return null;
  return cachePath.startsWith("/") ? `file://${cachePath}` : cachePath;
}

/**
 * 起動時に保存済み容量を読み、動画・iOS画像へ適用する。プレイヤー生成前に完了させる。
 * Android画像は同じネイティブ保存値をGlide初期化時に適用する。
 * @returns キャッシュ設定の完了を表すPromise。
 */
export const configureMediaPreviewCache = createSharedInitialization(async () => {
  const cacheLimits = await loadActiveMediaCacheLimits();
  await setVideoCacheSizeAsync(cacheLimits.videoMb * MEGABYTE);
  if (Platform.OS === "ios") {
    Image.configureCache({
      maxDiskSize: cacheLimits.imageMb * MEGABYTE,
      maxMemoryCost: IOS_NATIVE_MEMORY_CAPACITY_MB * MEGABYTE,
      maxMemoryCount: IOS_NATIVE_MEMORY_ITEM_LIMIT,
    });
  }
  await loadRepairedCacheKeys().catch(() => undefined);
});

/** この実行中にネイティブキャッシュ済みと確認できたURLか同期判定する。 */
export function hasMediaPreviewCache(url: string) {
  return cacheState.isKnown(getNativeCacheKey(url));
}

/** ネイティブディスクキャッシュを非同期で確認し、以後の同期判定へ記録する。 */
export async function checkMediaPreviewCache(url: string) {
  const cacheKey = getNativeCacheKey(url);
  if (cacheState.isKnown(cacheKey)) return true;
  const pending = pendingCacheChecks.get(cacheKey);
  if (pending) return pending;
  const generation = cacheState.generation();
  const check = Image.getCachePathAsync(cacheKey)
    .then((cachePath) => {
      if (!cachePath || generation !== cacheState.generation()) return false;
      cacheState.rememberKnown(cacheKey);
      return true;
    })
    .catch(() => false)
    .finally(() => {
      if (pendingCacheChecks.get(cacheKey) === check) pendingCacheChecks.delete(cacheKey);
    });
  pendingCacheChecks.set(cacheKey, check);
  return check;
}

/** 表示完了したURLをキャッシュ済みとして記録し、修復キーをこの時点で確定する。 */
export function rememberMediaPreviewCache(url: string) {
  const { cacheKey: baseKey } = getBaseImageSource(url);
  if (cacheState.confirmImage(baseKey)) void enqueueRepairedCacheKeysSave().catch(() => undefined);
}

/** 表示に失敗した未確定の修復キーを破棄し、直前の参照先へ戻す。 */
export function rejectMediaPreviewCache(url: string) {
  const { cacheKey: baseKey } = getBaseImageSource(url);
  if (cacheState.rejectImage(baseKey)) invalidateAnimatedImageFormats(url);
}

/** ネイティブキャッシュの上限情報を返す。使用量と件数は公開APIで取得できない。 */
export async function getMediaPreviewCacheInfo(): Promise<MediaPreviewCacheInfo> {
  await configureMediaPreviewCache();
  const cacheLimits = getActiveMediaCacheLimits();
  return {
    managed: true,
    limits: cacheLimits,
  };
}

/**
 * 元URLを改変せずに画像を再取得し、新しいキャッシュキーへ正常な元データを書き込む。
 * @param url 再取得する画像URL。
 * @param policy GET応答で確認するサイズ制限。
 * @returns 新しい取得や一括削除により結果が破棄された場合はfalse。
 */
export async function repairMediaPreviewCache(url: string, policy?: MediaImageSizePolicy) {
  await configureMediaPreviewCache();
  const { source, cacheKey: baseKey } = getBaseImageSource(url);
  const uri = typeof source === "string" ? source : source.uri;
  if (!uri || !/^https?:\/\//i.test(uri)) throw new Error("再取得できない画像URLです");
  const headers = typeof source === "string" ? undefined : source.headers;
  const ticket = cacheState.beginRepair(baseKey);
  const temporaryFile = new File(
    Paths.cache,
    `media-preview-repair-${Date.now()}-${ticket.sequence}${getTemporaryImageExtension(uri)}`,
  );
  try {
    const downloadedFile = await downloadMediaFile(uri, temporaryFile, headers, "image", policy);
    if (!cacheState.isRepairCurrent(ticket)) return false;
    const repairedKey = `${baseKey}#ole-cache-repair-${Date.now()}-${ticket.sequence}`;
    await Image.writeToCacheAsync(downloadedFile.uri, repairedKey);
    if (!cacheState.isRepairCurrent(ticket)) return false;
    await Image.clearMemoryCache().catch(() => false);
    const staged = cacheState.stageRepair(ticket, repairedKey);
    if (staged) invalidateAnimatedImageFormats(url);
    return staged;
  } finally {
    cacheState.finishRepair(ticket);
    try {
      temporaryFile.delete();
    } catch {
      // 失敗途中で一時ファイルが作られなかった場合は何もしない。
    }
  }
}

/** 旧API互換で、指定画像を元URLのまま個別修復する。 */
export async function removeMediaPreviewCache(url: string) {
  await repairMediaPreviewCache(url);
}

/** バックグラウンド遷移時に、ネイティブの再生成可能な画像メモリを解放する。 */
export async function releaseMediaPreviewRuntimeMemory() {
  releaseVideoThumbnailRuntimeMemory();
  await Image.clearMemoryCache().catch(() => false);
}

/** 動画本体・画像・補助キャッシュと修復キーを削除する。再生中の削除失敗は呼び出し元へ通知する。 */
export async function clearMediaPreviewCache() {
  await configureMediaPreviewCache();
  await clearVideoCacheAsync();
  cacheState.clear();
  invalidateAnimatedImageFormats();
  clearMediaPreviewFailures();
  clearVideoThumbnailMemoryCache();
  pendingCacheChecks.clear();
  await runCacheClearOperations([
    { label: "アニメーション原本", run: clearAnimatedImageOriginalDiskCache },
    {
      label: "動画サムネイル",
      async run() {
        try {
          await clearVideoThumbnailDiskCache();
        } finally {
          await waitForVideoThumbnailDiskWrites();
        }
      },
    },
    { label: "画像", run: () => Image.clearDiskCache() },
    { label: "画像メモリ", run: () => Image.clearMemoryCache() },
    { label: "修復情報", run: enqueueRepairedCacheKeysSave },
  ]);
}
