/** 保存済みJPEGを優先し、同じ動画のサムネイル生成を共有する。 */
import { Image } from "expo-image";
import { createVideoPlayer, useVideoPlayer, VideoView } from "expo-video";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import { configureMediaPreviewCache } from "@/functions/media/mediaPreviewCache";
import { getMediaRequestUrl } from "@/functions/media/mediaRequestUrl";
import { getAdaptiveThumbnailZoom, getThumbnailZoomLayout } from "@/functions/media/thumbnailFit";
import { createDirectVideoSource, createVideoThumbnailSource } from "@/functions/media/videoSource";
import { readVideoThumbnailDiskCache } from "@/functions/media/videoThumbnailDiskCache";
import {
  acquireVideoThumbnail,
  getVideoThumbnailCacheKey,
  getVideoThumbnailMemoryGeneration,
  hasVideoThumbnailMemoryCache,
  isVideoThumbnailMemoryGenerationCurrent,
  persistVideoThumbnail,
  rememberVideoThumbnail,
  type VideoThumbnailHandle,
} from "@/functions/media/videoThumbnailMemory";

type Props = {
  url: string;
  width: number;
  height: number;
  borderRadius?: number;
  dark?: boolean;
  /** 表示完了を通知し、取得停止中も親がサムネイルを保持できるようにする。 */
  onReady?: () => void;
};

type LoadedVideoDimensions = {
  height: number;
  url: string;
  width: number;
};

type WebVideoElement = {
  videoHeight?: number;
  videoWidth?: number;
};

let androidThumbnailQueue: Promise<void> = Promise.resolve();
type VideoThumbnailJob = {
  consumers: number;
  generation: ReturnType<typeof getVideoThumbnailMemoryGeneration>;
  promise: Promise<void>;
};
const videoThumbnailJobs = new Map<string, VideoThumbnailJob>();
const ANDROID_VIDEO_THUMBNAIL_MOUNT_DELAY = 120;
const VIDEO_THUMBNAIL_MAX_SIZE = 480;

/** Androidの動画デコーダーが同時に複数起動しないよう、サムネイル生成を直列化する。 */
function enqueueAndroidThumbnail(task: () => Promise<void>) {
  const request = androidThumbnailQueue.then(task, task);
  androidThumbnailQueue = request.catch(() => undefined);
  return request;
}

/** 同一動画のJPEG読み込みと新規生成を共有し、利用者が離れたジョブの生成を取り消す。 */
function subscribeVideoThumbnail(url: string) {
  const cacheKey = getVideoThumbnailCacheKey(url);
  const existingJob = videoThumbnailJobs.get(cacheKey);
  if (
    existingJob &&
    existingJob.consumers > 0 &&
    isVideoThumbnailMemoryGenerationCurrent(cacheKey, existingJob.generation)
  ) {
    existingJob.consumers += 1;
    return {
      cacheKey,
      promise: existingJob.promise,
      release: () => {
        existingJob.consumers = Math.max(0, existingJob.consumers - 1);
      },
    };
  }

  const generation = getVideoThumbnailMemoryGeneration(cacheKey);
  const job: VideoThumbnailJob = { consumers: 1, generation, promise: Promise.resolve() };
  const startedAt = performance.now();
  const canGenerate = () => job.consumers > 0 && isVideoThumbnailMemoryGenerationCurrent(cacheKey, generation);
  /** キャッシュミス時にだけプレイヤーを作成し、生成結果を共有キャッシュへ保存する。 */
  const generate = async () => {
    if (!canGenerate() || hasVideoThumbnailMemoryCache(cacheKey)) return;

    await configureMediaPreviewCache().catch(() => undefined);
    if (!canGenerate()) return;
    const player = createVideoPlayer(createVideoThumbnailSource(url));
    try {
      const [thumbnail] = await player.generateThumbnailsAsync(0.25, {
        maxHeight: VIDEO_THUMBNAIL_MAX_SIZE,
        maxWidth: VIDEO_THUMBNAIL_MAX_SIZE,
      });
      if (!thumbnail) throw new Error("動画サムネイルを生成できませんでした");
      if (job.consumers === 0 || !rememberVideoThumbnail(cacheKey, thumbnail, generation)) {
        thumbnail.release();
      } else {
        persistVideoThumbnail(cacheKey);
      }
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
    if (!canGenerate()) return;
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

  return {
    cacheKey,
    promise: job.promise,
    release: () => {
      job.consumers = Math.max(0, job.consumers - 1);
    },
  };
}

/** Webでは動画要素を自動再生せず、先頭フレームをプレビューとして表示する。 */
function WebVideoThumbnail({ url, width, height, onReady }: Pick<Props, "url" | "width" | "height" | "onReady">) {
  const source = useMemo(() => createDirectVideoSource(url), [url]);
  const player = useVideoPlayer(source);
  const videoViewRef = useRef<VideoView | null>(null);
  const [loadedDimensions, setLoadedDimensions] = useState<LoadedVideoDimensions | null>(null);
  const zoom =
    loadedDimensions?.url === url
      ? getAdaptiveThumbnailZoom(loadedDimensions.width, loadedDimensions.height, width, height)
      : 1;
  const handleFirstFrameRender = useCallback(() => {
    onReady?.();
    const video = videoViewRef.current?.nativeRef.current as WebVideoElement | null | undefined;
    const videoWidth = video?.videoWidth ?? 0;
    const videoHeight = video?.videoHeight ?? 0;
    if (videoWidth <= 0 || videoHeight <= 0) return;
    setLoadedDimensions({ height: videoHeight, url, width: videoWidth });
  }, [onReady, url]);

  return (
    <VideoView
      ref={videoViewRef}
      player={player}
      nativeControls={false}
      contentFit="contain"
      allowsVideoFrameAnalysis={false}
      onFirstFrameRender={handleFirstFrameRender}
      style={[styles.videoFrame, getThumbnailZoomLayout(width, height, zoom)]}
    />
  );
}

/** ネイティブでは動画フレームを静止画化し、生成直後にプレイヤーを解放する。 */
function NativeVideoThumbnail({ url, width, height, dark = false, onReady }: Props) {
  const [thumbnail, setThumbnail] = useState<VideoThumbnailHandle | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let releaseSubscription: (() => void) | null = null;
    setThumbnail(null);
    setFailed(false);

    const releaseCurrentSubscription = () => {
      const release = releaseSubscription;
      releaseSubscription = null;
      release?.();
    };

    /** キャッシュ済み参照をこの表示へ移し、存在しない場合だけfalseを返す。 */
    const displayCachedThumbnail = (cacheKey: string) => {
      const cached = acquireVideoThumbnail(cacheKey);
      if (!cached) return false;
      if (cancelled) cached.release();
      else setThumbnail(cached);
      return true;
    };

    const generateAndDisplayThumbnail = async () => {
      const subscription = subscribeVideoThumbnail(url);
      releaseSubscription = subscription.release;
      try {
        await subscription.promise;
      } finally {
        releaseCurrentSubscription();
      }
      if (cancelled) return;
      if (!displayCachedThumbnail(subscription.cacheKey)) {
        throw new Error("動画サムネイルのキャッシュを読み込めませんでした");
      }
    };

    if (!displayCachedThumbnail(getVideoThumbnailCacheKey(url))) {
      void generateAndDisplayThumbnail().catch(() => {
        if (!cancelled) setFailed(true);
      });
    }

    return () => {
      cancelled = true;
      releaseCurrentSubscription();
    };
  }, [url]);

  useEffect(() => () => thumbnail?.release(), [thumbnail]);

  if (!thumbnail) {
    return (
      <View style={[styles.placeholder, dark && styles.placeholderDark, { width, height }]}>
        {failed ? (
          <Text style={[styles.placeholderIcon, dark && styles.placeholderTextDark]}>▶</Text>
        ) : (
          <Text style={[styles.loading, dark && styles.placeholderTextDark]}>動画を読み込み中…</Text>
        )}
      </View>
    );
  }
  const zoom = getAdaptiveThumbnailZoom(thumbnail.thumbnail.width, thumbnail.thumbnail.height, width, height);
  return (
    <Image
      source={thumbnail.thumbnail}
      contentFit="contain"
      onDisplay={onReady}
      style={getThumbnailZoomLayout(width, height, zoom)}
    />
  );
}

/**
 * URLから動画の静止サムネイルを表示する。
 * Webは先頭フレーム、Android/iOSは共有メモリキャッシュへ生成した静止画を使用する。
 */
export function VideoThumbnailPreview({ url, width, height, borderRadius = 0, dark = false, onReady }: Props) {
  const requestUrl = useMemo(() => getMediaRequestUrl(url), [url]);
  return (
    <View style={[styles.container, { width, height, borderRadius }]}>
      {Platform.OS === "web" ? (
        <WebVideoThumbnail url={requestUrl} width={width} height={height} onReady={onReady} />
      ) : (
        <NativeVideoThumbnail url={requestUrl} width={width} height={height} dark={dark} onReady={onReady} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { overflow: "hidden", backgroundColor: "#000" },
  videoFrame: { pointerEvents: "none" },
  placeholder: { alignItems: "center", justifyContent: "center", backgroundColor: "#e2e8f0" },
  placeholderDark: { backgroundColor: "#303846" },
  placeholderIcon: { color: "#64748b", fontSize: 30 },
  placeholderTextDark: { color: "#cbd5e1" },
  loading: { paddingHorizontal: 8, color: "#475569", fontSize: 10, fontWeight: "700", textAlign: "center" },
});
