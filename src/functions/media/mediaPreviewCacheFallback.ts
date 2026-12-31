/** Webなど、アプリが画像ファイルを直接管理しない環境向けのキャッシュ操作。 */
import { Image, type ImageSource } from "expo-image";
import type { MediaImageSizePolicy } from "@/functions/media/mediaImageSizePolicy";
import type { MediaPreviewCacheInfo } from "@/functions/media/mediaPreviewCache.types";
import { clearMediaPreviewFailures } from "@/functions/media/mediaPreviewFailureMemory";
import { getMediaImageSource } from "@/functions/media/mediaRequestUrl";
export const checksPreviewSizeOnDownload = false;
export type { MediaPreviewCacheInfo } from "@/functions/media/mediaPreviewCache.types";

/** 元の取得先とリクエスト設定を表示用の画像ソースとして返す。 */
export function getMediaPreviewImageSource(url: string) {
  return getMediaImageSource(url);
}

/** 保存先ファイルを参照できないため、常にnullを返す。 */
export async function getMediaPreviewCacheFileUri(_url: string) {
  return null;
}

/** 保存状態が不明なため、同期照会では未確認を表すfalseを返す。 */
export function hasMediaPreviewCache(_url: string) {
  return false;
}

/** 非同期照会でもキャッシュ済みであることを保証できないためfalseを返す。 */
export async function checkMediaPreviewCache(_url: string) {
  return false;
}

/** 表示済みURLの索引はネイティブ版だけが管理する。 */
export function rememberMediaPreviewCache(_url: string, _source: string | ImageSource) {
  return true;
}

/** 修復用キャッシュキーはネイティブ版だけが管理する。 */
export function rejectMediaPreviewCache(_url: string, _source: string | ImageSource) {
  return true;
}

/** キャッシュ容量の割り当ては実行環境に委ねる。 */
export async function configureMediaPreviewCache() {}

/** 容量をアプリ側で集計できないことを設定画面へ伝える。 */
export async function getMediaPreviewCacheInfo(): Promise<MediaPreviewCacheInfo> {
  return { managed: false };
}

/** 画像の再表示に備え、expo-imageのメモリキャッシュを解放する。 */
export async function repairMediaPreviewCache(_url: string, _policy?: MediaImageSizePolicy) {
  await Image.clearMemoryCache().catch(() => false);
  return true;
}

/** 旧API互換で、指定画像の再取得準備を行う。 */
export async function removeMediaPreviewCache(url: string) {
  await repairMediaPreviewCache(url);
}

/** メモリ不足時に、再取得できる画像をexpo-imageのメモリから解放する。 */
export async function releaseMediaPreviewRuntimeMemory() {
  await Image.clearMemoryCache().catch(() => false);
}

/** 失敗したURLの記録を消し、ディスクとメモリの画像キャッシュを両方とも削除しようとする。 */
export async function clearMediaPreviewCache() {
  clearMediaPreviewFailures();
  await Promise.allSettled([Image.clearDiskCache(), Image.clearMemoryCache()]);
}
