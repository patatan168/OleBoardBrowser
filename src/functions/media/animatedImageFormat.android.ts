import { requireNativeModule } from "expo-modules-core";
import type { AnimatedImageFormat } from "@/functions/media/animatedImageFormat";
import { getCachedAnimatedImageOriginalFileUri } from "@/functions/media/animatedImageOriginalDiskCache";
import { shouldStopMediaAutoRetry } from "@/functions/media/mediaHttpFailure";
import { getMediaPreviewCacheFileUri } from "@/functions/media/mediaPreviewCache";
import { rememberMediaPreviewFailure } from "@/functions/media/mediaPreviewFailureMemory";
import { getMediaImageSource } from "@/functions/media/mediaRequestUrl";
import { isAnimatedImageCandidateUrl } from "@/functions/media/mediaUrl";
import { readAnimatedImageFormat } from "./animatedImageFormatCache";

type AndroidAnimatedImageModule = {
  detectAnimatedImageFormatAsync(sourceUri: string, headers: Record<string, string>): Promise<string | null>;
};

const nativeModule = requireNativeModule<AndroidAnimatedImageModule>("AndroidAnimatedImage");
function normalizeFormat(value: string | null): AnimatedImageFormat | null {
  return value === "gif" || value === "apng" || value === "webp" || value === "avif" ? value : null;
}

/** 画像本体を調べ、実際に複数フレームを持つ形式だけを返す。 */
export function detectAnimatedImageFormat(url: string): Promise<AnimatedImageFormat | null> {
  if (!isAnimatedImageCandidateUrl(url)) return Promise.resolve(null);
  return readAnimatedImageFormat(
    url,
    async () => {
      const cachedUri = getCachedAnimatedImageOriginalFileUri(url);
      const previewCacheUri = cachedUri ? null : await getMediaPreviewCacheFileUri(url);
      const source = cachedUri ?? previewCacheUri ?? getMediaImageSource(url);
      const sourceUri = typeof source === "string" ? source : source.uri;
      if (!sourceUri) return null;
      const headers = typeof source === "string" || cachedUri || previewCacheUri ? {} : (source.headers ?? {});
      return normalizeFormat(await nativeModule.detectAnimatedImageFormatAsync(sourceUri, headers));
    },
    (reason) => {
      if (shouldStopMediaAutoRetry(reason)) rememberMediaPreviewFailure(url, true);
    },
  );
}
