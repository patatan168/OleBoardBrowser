import { requireOptionalNativeModule } from "expo";
import { Image, type ImageSource } from "expo-image";
import { getAnimatedImageThumbnailCacheKey, getImageCacheKey } from "./imageCacheSource";
import type { SafetyResult } from "./imageSafety";
import { getMediaRequestUrl } from "./mediaRequestUrl";
import { videoFrameUri } from "./videoThumbnailDiskCache";
import { getVideoThumbnailCacheKey, videoSampleKeys, waitForVideoThumbnailDiskWrites } from "./videoThumbnailMemory";

export const imageSafety = requireOptionalNativeModule<{
  inspect(paths: string[]): Promise<SafetyResult>;
  clear(): Promise<void>;
}>("ImageSafety");

let pending = Promise.resolve();

/** 同時推論を1件に制限し、スクロールで離れた画像は開始前に取り消す。 */
export function inspectThumbnail(source: string | ImageSource, url: string, signal: AbortSignal, video = false) {
  const task = pending
    .then(async () => {
      if (signal.aborted || !imageSafety) return null;
      if (video) {
        await waitForVideoThumbnailDiskWrites();
        const key = getVideoThumbnailCacheKey(getMediaRequestUrl(url));
        const files = [key, ...videoSampleKeys(key)].map(videoFrameUri);
        if (signal.aborted || files.some((file) => !file)) return null;
        return imageSafety.inspect(files.map((file) => decodeURIComponent((file ?? "").replace(/^file:\/\//, ""))));
      }
      const key = getImageCacheKey(source, url);
      const suffix = getAnimatedImageThumbnailCacheKey("");
      const originalKey = key.endsWith(suffix) ? key.slice(0, -suffix.length) : key;
      const path = await Image.getCachePathAsync(originalKey);
      if (signal.aborted || !path) return null;
      return imageSafety.inspect([path.replace(/^file:\/\//, "")]);
    })
    .catch(() => null);
  pending = task.then(() => {});
  return task;
}
