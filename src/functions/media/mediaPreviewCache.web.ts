/** Web固有の再取得だけを実装し、未対応操作は共通処理へ集約する。 */
import { Image } from "expo-image";
import { getMediaRequestUrl } from "@/functions/media/mediaRequestUrl";

export type { MediaPreviewCacheInfo } from "@/functions/media/mediaPreviewCache.types";
export {
  checkMediaPreviewCache,
  clearMediaPreviewCache,
  configureMediaPreviewCache,
  getMediaPreviewCacheFileUri,
  getMediaPreviewCacheInfo,
  getMediaPreviewImageSource,
  hasMediaPreviewCache,
  rejectMediaPreviewCache,
  releaseMediaPreviewRuntimeMemory,
  rememberMediaPreviewCache,
} from "@/functions/media/mediaPreviewCacheFallback";

/** Webでは再描画前にexpo-imageのメモリキャッシュを破棄する。 */
export async function repairMediaPreviewCache(url: string) {
  const response = await fetch(getMediaRequestUrl(url), { cache: "reload" });
  if (!response.ok) throw new Error(`画像の再取得に失敗しました (${response.status})`);
  await response.arrayBuffer();
  await Image.clearMemoryCache().catch(() => false);
}

/** 旧API互換で、指定画像をブラウザキャッシュから再取得する。 */
export async function removeMediaPreviewCache(url: string) {
  await repairMediaPreviewCache(url);
}
