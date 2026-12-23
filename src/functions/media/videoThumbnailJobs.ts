/** 動画サムネイルの生成・取得の共有・ネイティブ参照の解放を管理する。 */
import { createVideoPlayer, type VideoPlayer } from "expo-video";
import { Platform } from "react-native";
import { shouldStopMediaAutoRetry } from "@/functions/media/mediaHttpFailure";
import { configureMediaPreviewCache } from "@/functions/media/mediaPreviewCache";
import { hasMediaPreviewFailure, rememberMediaPreviewFailure } from "@/functions/media/mediaPreviewFailureMemory";
import { createVideoThumbnailSource } from "@/functions/media/videoSource";
import { readVideoThumbnailDiskCache } from "@/functions/media/videoThumbnailDiskCache";
import {
  getVideoThumbnailCacheKey,
  getVideoThumbnailMemoryGeneration,
  hasVideoThumbnailMemoryCache,
  isVideoThumbnailMemoryGenerationCurrent,
  persistVideoThumbnail,
  rememberVideoThumbnail,
} from "@/functions/media/videoThumbnailMemory";

let androidThumbnailQueue: Promise<void> = Promise.resolve();
type VideoThumbnailJob = {
  consumers: number;
  generation: ReturnType<typeof getVideoThumbnailMemoryGeneration>;
  promise: Promise<void>;
};
const videoThumbnailJobs = new Map<string, VideoThumbnailJob>();
const ANDROID_VIDEO_THUMBNAIL_MOUNT_DELAY = 120;
const VIDEO_THUMBNAIL_MAX_SIZE = 480;

/** デコーダーにHTTP情報が届かない端末でも、再生側のHTTPエラーで待機を終了する。 */
async function generateFirstFrame(player: VideoPlayer) {
  let listener: { remove(): void } | undefined;
  const httpFailure = new Promise<never>((_, reject) => {
    listener = player.addListener("statusChange", ({ error }) => {
      if (shouldStopMediaAutoRetry(error)) reject(error);
    });
  });
  try {
    const frames = player.generateThumbnailsAsync(0.25, {
      maxHeight: VIDEO_THUMBNAIL_MAX_SIZE,
      maxWidth: VIDEO_THUMBNAIL_MAX_SIZE,
    });
    try {
      return await Promise.race([frames, httpFailure]);
    } catch (reason) {
      // ネイティブの生成処理自体はキャンセルできないため、遅れて返った参照も解放する。
      void frames.then(
        (items) => {
          for (const item of items) item.release();
        },
        () => undefined,
      );
      throw reason;
    }
  } finally {
    listener?.remove();
  }
}

/** Androidの動画デコーダーが同時に複数起動しないよう、サムネイル生成を直列化する。 */
function enqueueAndroidThumbnail(task: () => Promise<void>) {
  const request = androidThumbnailQueue.then(task, task);
  androidThumbnailQueue = request.catch(() => undefined);
  return request;
}

/** 同一動画のJPEG読み込みと新規生成を共有し、利用者が離れたジョブの生成を取り消す。 */
export function subscribeVideoThumbnail(url: string) {
  const cacheKey = getVideoThumbnailCacheKey(url);
  const existingJob = videoThumbnailJobs.get(cacheKey);
  if (
    existingJob &&
    existingJob.consumers > 0 &&
    isVideoThumbnailMemoryGenerationCurrent(cacheKey, existingJob.generation)
  ) {
    return attachConsumer(cacheKey, existingJob);
  }

  const generation = getVideoThumbnailMemoryGeneration(cacheKey);
  const job: VideoThumbnailJob = { consumers: 0, generation, promise: Promise.resolve() };
  const startedAt = performance.now();
  const canGenerate = () => job.consumers > 0 && isVideoThumbnailMemoryGenerationCurrent(cacheKey, generation);
  /** キャッシュミス時にだけプレイヤーを作成し、生成結果を共有キャッシュへ保存する。 */
  const generate = async () => {
    if (!canGenerate() || hasVideoThumbnailMemoryCache(cacheKey) || hasMediaPreviewFailure(cacheKey)) return;

    await configureMediaPreviewCache().catch(() => undefined);
    if (!canGenerate()) return;
    const player = createVideoPlayer(createVideoThumbnailSource(url));
    try {
      const [thumbnail] = await generateFirstFrame(player);
      if (!thumbnail) throw new Error("動画サムネイルを生成できませんでした");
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
    } finally {
      player.release();
    }
  };
  /** 保存済みJPEGは動画デコーダーの待機列を通さず表示できるようにする。 */
  const load = async () => {
    const cachedThumbnail = await readVideoThumbnailDiskCache(cacheKey).catch(() => null);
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
    },
  };
}
