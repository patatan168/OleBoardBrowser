/** 動画サムネイルの生成・取得の共有・ネイティブ参照の解放を管理する。 */
import { Platform } from "react-native";
import { shouldStopMediaAutoRetry } from "@/functions/media/mediaHttpFailure";
import { configureMediaPreviewCache } from "@/functions/media/mediaPreviewCache";
import { hasMediaPreviewFailure, rememberMediaPreviewFailure } from "@/functions/media/mediaPreviewFailureMemory";
import {
  invalidateVideoThumbnailDiskCache,
  readVideoThumbnailDiskCache,
  writeVideoThumbnailDiskCache,
} from "@/functions/media/videoThumbnailDiskCache";
import { generateVideoThumbnail, type VideoSourceWait } from "@/functions/media/videoThumbnailFrame";
import {
  beginVideoThumbnailGeneration,
  finishVideoThumbnailGeneration,
  getVideoThumbnailCacheKey,
  hasVideoSamples,
  hasVideoThumbnailMemoryCache,
  isVideoThumbnailMemoryGenerationCurrent,
  persistVideoThumbnail,
  rememberVideoThumbnail,
  videoSampleKeys,
} from "@/functions/media/videoThumbnailMemory";

let androidThumbnailQueue: Promise<void> = Promise.resolve();
type VideoThumbnailJob = VideoSourceWait & {
  consumers: number;
  generation: ReturnType<typeof beginVideoThumbnailGeneration>;
  promise: Promise<void>;
};
const videoThumbnailJobs = new Map<string, VideoThumbnailJob>();
const ANDROID_VIDEO_THUMBNAIL_MOUNT_DELAY = 120;

/** Androidの動画デコーダーが同時に複数起動しないよう、サムネイル生成を直列化する。 */
function enqueueAndroidThumbnail(task: () => Promise<void>) {
  const request = androidThumbnailQueue.then(task, task);
  androidThumbnailQueue = request.catch(() => undefined);
  return request;
}

/** 同一動画のJPEG読み込みと新規生成を共有し、利用者が離れたジョブの生成を取り消す。 */
export function subscribeVideoThumbnail(url: string, sampleVideo = false) {
  const cacheKey = getVideoThumbnailCacheKey(url);
  const needsSamples = () => sampleVideo && !hasVideoSamples(cacheKey);
  const existingJob = videoThumbnailJobs.get(cacheKey);
  if (
    existingJob &&
    existingJob.consumers > 0 &&
    isVideoThumbnailMemoryGenerationCurrent(cacheKey, existingJob.generation)
  ) {
    return attachConsumer(cacheKey, existingJob);
  }

  // 再取得で無効になった世代の応答待ちは、新しい取得をブロックさせない。
  existingJob?.cancelWait?.();
  const generation = beginVideoThumbnailGeneration(cacheKey);
  const job: VideoThumbnailJob = { consumers: 0, generation, promise: Promise.resolve() };
  const startedAt = performance.now();
  const canGenerate = () => job.consumers > 0 && isVideoThumbnailMemoryGenerationCurrent(cacheKey, generation);
  /** キャッシュミス時にだけプレイヤーを作成し、生成結果を共有キャッシュへ保存する。 */
  const generate = async () => {
    if (
      !canGenerate() ||
      (!needsSamples() && hasVideoThumbnailMemoryCache(cacheKey)) ||
      hasMediaPreviewFailure(cacheKey)
    )
      return;

    await configureMediaPreviewCache().catch(() => undefined);
    if (!canGenerate()) return;
    try {
      const thumbnail = await generateVideoThumbnail(
        url,
        job,
        canGenerate,
        sampleVideo
          ? async (samples) => {
              if (!canGenerate()) return;
              const keys = videoSampleKeys(cacheKey);
              for (const key of keys) invalidateVideoThumbnailDiskCache(key);
              if (samples.length !== keys.length) return;
              await Promise.allSettled(
                samples.map((sample, index) => writeVideoThumbnailDiskCache(keys[index], sample)),
              );
            }
          : undefined,
      );
      if (!thumbnail) return;
      if (job.consumers === 0 || !rememberVideoThumbnail(cacheKey, thumbnail, generation)) {
        thumbnail.release();
      } else {
        persistVideoThumbnail(cacheKey);
      }
    } catch (reason) {
      if (canGenerate() && shouldStopMediaAutoRetry(reason)) {
        rememberMediaPreviewFailure(cacheKey, true);
      }
      throw reason;
    }
  };
  /** 保存済みJPEGは動画デコーダーの待機列を通さず表示できるようにする。 */
  const load = async () => {
    // 保存済みJPEGを省く場合も購読登録後に有効性を確認する。
    const cachedThumbnail = await (needsSamples() ? null : readVideoThumbnailDiskCache(cacheKey).catch(() => null));
    if (cachedThumbnail) {
      if (job.consumers === 0 || !rememberVideoThumbnail(cacheKey, cachedThumbnail, generation)) {
        cachedThumbnail.release();
      }
      return;
    }
    if (!canGenerate() || hasMediaPreviewFailure(cacheKey)) return;
    if (Platform.OS !== "android") {
      await generate();
      return;
    }
    // 高速スクロールで通過するセルが動画デコーダーを起動するのを防ぐ。
    const delay = ANDROID_VIDEO_THUMBNAIL_MOUNT_DELAY - (performance.now() - startedAt);
    if (delay > 0) await new Promise<void>((resolve) => setTimeout(resolve, Math.ceil(delay)));
    if (canGenerate()) await enqueueAndroidThumbnail(generate);
  };
  job.promise = load().finally(() => {
    finishVideoThumbnailGeneration(cacheKey, generation);
    if (videoThumbnailJobs.get(cacheKey) === job) videoThumbnailJobs.delete(cacheKey);
  });
  videoThumbnailJobs.set(cacheKey, job);

  return attachConsumer(cacheKey, job);
}

/** 同じ取得を共有する表示ごとに、購読解除を一度だけ受け付ける。 */
function attachConsumer(cacheKey: string, job: VideoThumbnailJob) {
  job.consumers++;
  let active = true;
  return {
    cacheKey,
    promise: job.promise,
    release() {
      if (!active) return;
      active = false;
      job.consumers--;
      if (job.consumers === 0) job.cancelWait?.();
    },
  };
}
