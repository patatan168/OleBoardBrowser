import { requireOptionalNativeModule } from "expo";
import { Image, type ImageSource } from "expo-image";
import { getAnimatedImageThumbnailCacheKey, getImageCacheKey } from "./imageCacheSource";
import type { SafetyResult } from "./imageSafety";
import { getMediaRequestUrl } from "./mediaRequestUrl";
import { videoFrameUri } from "./videoThumbnailDiskCache";
import { getVideoThumbnailCacheKey, videoSampleKeys, waitForVideoThumbnailDiskWrites } from "./videoThumbnailMemory";

export const imageSafety = requireOptionalNativeModule<{
  prepare?(): Promise<void>;
  release?(): Promise<void>;
  inspect(paths: string[]): Promise<SafetyResult>;
  inspectForDisplay?(paths: string[], hideGore: boolean): Promise<SafetyResult>;
}>("ImageSafety");

let preparing: Promise<void> | undefined;
let releasing: Promise<void> | undefined;
let releaseWhenIdle = false;
const waiting: Array<() => void> = [];
const capacity = 2;
let available = capacity;
const idleDelayMs = 30_000;
let idleTimer: ReturnType<typeof setTimeout> | undefined;

/** 連続するサムネイルの判定中はセッションを維持する。 */
function cancelIdleRelease() {
  if (idleTimer === undefined) return;
  clearTimeout(idleTimer);
  idleTimer = undefined;
}

/** 画像の取得が失敗し、準備だけで終わった場合にもセッションを解放する。 */
function scheduleIdleRelease() {
  if (!imageSafety?.release || available !== capacity) return;
  cancelIdleRelease();
  idleTimer = setTimeout(releaseImageSafety, idleDelayMs);
}

/** サムネイルの読み込みと並行して準備し、失敗または解放後に再準備する。 */
export function prepareImageSafety() {
  if (!imageSafety?.prepare) return;
  scheduleIdleRelease();
  if (preparing) return;
  const start = () => imageSafety.prepare?.();
  const request = (releasing ? releasing.then(start) : start())?.catch(() => {
    if (preparing === request) preparing = undefined;
  });
  preparing = request;
}

/** 待機中の判定を含めて完了後に解放する。再開時は古い解放処理の完了を待つ。 */
export function releaseImageSafety() {
  cancelIdleRelease();
  if (!imageSafety?.release) return;
  releaseWhenIdle = available !== capacity;
  if (releaseWhenIdle || (releasing && !preparing)) return;
  const previous = preparing;
  preparing = undefined;
  const request = Promise.resolve(previous)
    .then(() => imageSafety.release?.())
    .catch(() => undefined)
    .finally(() => {
      if (releasing === request) releasing = undefined;
    });
  releasing = request;
}

/** 推論中の1件と次のデコード用の1件だけを渡し、画面外に出た待機分は省く。 */
export async function inspectThumbnail(
  source: string | ImageSource,
  url: string,
  signal: AbortSignal,
  video = false,
  hideGore?: boolean,
) {
  if (signal.aborted || !imageSafety) return null;
  cancelIdleRelease();
  const inspect = (paths: string[]) =>
    hideGore !== undefined && imageSafety.inspectForDisplay
      ? imageSafety.inspectForDisplay(paths, hideGore)
      : imageSafety.inspect(paths);
  if (available > 0) available--;
  else await new Promise<void>((resolve) => waiting.push(resolve));
  try {
    if (releasing) await releasing;
    if (signal.aborted) return null;
    if (video) {
      await waitForVideoThumbnailDiskWrites();
      const key = getVideoThumbnailCacheKey(getMediaRequestUrl(url));
      const files = [key, ...videoSampleKeys(key)].map(videoFrameUri);
      if (signal.aborted || files.some((file) => !file)) return null;
      return await inspect(files.map((file) => decodeURIComponent((file ?? "").replace(/^file:\/\//, ""))));
    }
    const key = getImageCacheKey(source, url);
    const suffix = getAnimatedImageThumbnailCacheKey("");
    const originalKey = key.endsWith(suffix) ? key.slice(0, -suffix.length) : key;
    const path = await Image.getCachePathAsync(originalKey);
    if (signal.aborted || !path) return null;
    return await inspect([path.replace(/^file:\/\//, "")]);
  } catch {
    return null;
  } finally {
    const next = waiting.shift();
    if (next) next();
    else {
      available++;
      if (available === capacity) {
        if (releaseWhenIdle) releaseImageSafety();
        else scheduleIdleRelease();
      }
    }
  }
}
