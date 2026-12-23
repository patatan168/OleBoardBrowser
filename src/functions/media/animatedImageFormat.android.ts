import { requireNativeModule } from "expo-modules-core";
import type { AnimatedImageFormat } from "@/functions/media/animatedImageFormat";
import { getCachedAnimatedImageOriginalFileUri } from "@/functions/media/animatedImageOriginalDiskCache";
import { shouldStopMediaAutoRetry } from "@/functions/media/mediaHttpFailure";
import { getMediaPreviewCacheFileUri } from "@/functions/media/mediaPreviewCache";
import { rememberMediaPreviewFailure } from "@/functions/media/mediaPreviewFailureMemory";
import { getMediaImageSource } from "@/functions/media/mediaRequestUrl";
import { isAnimatedImageCandidateUrl } from "@/functions/media/mediaUrl";

type AndroidAnimatedImageModule = {
  detectAnimatedImageFormatAsync(sourceUri: string, headers: Record<string, string>): Promise<string | null>;
};

const nativeModule = requireNativeModule<AndroidAnimatedImageModule>("AndroidAnimatedImage");
const detectedFormats = new Map<string, AnimatedImageFormat | null>();
const pendingDetections = new Map<string, Promise<AnimatedImageFormat | null>>();

function normalizeFormat(value: string | null): AnimatedImageFormat | null {
  return value === "gif" || value === "apng" || value === "webp" || value === "avif" ? value : null;
}

/** 画像本体を調べ、実際に複数フレームを持つ形式だけを返す。 */
export function detectAnimatedImageFormat(url: string): Promise<AnimatedImageFormat | null> {
  if (!isAnimatedImageCandidateUrl(url)) return Promise.resolve(null);
  if (detectedFormats.has(url)) return Promise.resolve(detectedFormats.get(url) ?? null);
  const pending = pendingDetections.get(url);
  if (pending) return pending;

  const detection = (async () => {
    const cachedUri = getCachedAnimatedImageOriginalFileUri(url);
    const previewCacheUri = cachedUri ? null : await getMediaPreviewCacheFileUri(url);
    const source = cachedUri ?? previewCacheUri ?? getMediaImageSource(url);
    const sourceUri = typeof source === "string" ? source : source.uri;
    if (!sourceUri) return null;
    const headers = typeof source === "string" || cachedUri || previewCacheUri ? {} : (source.headers ?? {});
    const format = normalizeFormat(await nativeModule.detectAnimatedImageFormatAsync(sourceUri, headers));
    detectedFormats.set(url, format);
    return format;
  })()
    .catch((reason) => {
      if (shouldStopMediaAutoRetry(reason)) rememberMediaPreviewFailure(url, true);
      return null;
    })
    .finally(() => pendingDetections.delete(url));
  pendingDetections.set(url, detection);
  return detection;
}
