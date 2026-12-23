import { createVideoPlayer, type VideoPlayer } from "expo-video";
import { Platform } from "react-native";
import { MEDIA_RESPONSE_TIMEOUT_MS, shouldStopMediaAutoRetry } from "@/functions/media/mediaHttpFailure";
import { createVideoThumbnailSource } from "@/functions/media/videoSource";

const VIDEO_THUMBNAIL_MAX_SIZE = 480;

/** フレーム抽出前の応答待ちだけを、購読側から解除できるようにする。 */
export type VideoSourceWait = { cancelWait?: () => void };

/** 開始後は中断できないため、再生エラーより遅れて届いたネイティブ参照も解放する。 */
async function extractFrame(player: VideoPlayer, failure: Promise<never>) {
  const frames = player.generateThumbnailsAsync(0.25, {
    maxHeight: VIDEO_THUMBNAIL_MAX_SIZE,
    maxWidth: VIDEO_THUMBNAIL_MAX_SIZE,
  });
  try {
    const [thumbnail] = await Promise.race([frames, failure]);
    if (!thumbnail) throw new Error("動画サムネイルを生成できませんでした");
    return thumbnail;
  } catch (reason) {
    void frames.then(
      (items) => {
        for (const item of items) item.release();
      },
      () => undefined,
    );
    throw reason;
  }
}

/** AndroidのMediaMetadataRetrieverが403でも再接続するため、動画トラックを確認してから抽出する。 */
export async function generateVideoThumbnail(url: string, wait: VideoSourceWait, isCurrent: () => boolean) {
  const player = createVideoPlayer(createVideoThumbnailSource(url));
  let statusListener: { remove(): void } | undefined;
  let ready: (() => void) | undefined;
  try {
    const failure = new Promise<never>((_, reject) => {
      statusListener = player.addListener("statusChange", ({ status, error }) => {
        if (status === "error" || shouldStopMediaAutoRetry(error)) {
          reject(error ?? new Error("動画の読み込みに失敗しました"));
        } else if (status === "readyToPlay") ready?.();
      });
    });
    if (Platform.OS === "android" && /^https?:/i.test(url) && player.status !== "readyToPlay") {
      let sourceListener: { remove(): void } | undefined;
      let timeout: ReturnType<typeof setTimeout> | undefined;
      const loaded = new Promise<void>((resolve, reject) => {
        ready = resolve;
        wait.cancelWait = resolve;
        sourceListener = player.addListener("sourceLoad", ({ availableVideoTracks }) => {
          if (availableVideoTracks.length > 0) resolve();
        });
        timeout = setTimeout(() => reject(new Error("動画の応答がありません")), MEDIA_RESPONSE_TIMEOUT_MS);
      });
      try {
        await Promise.race([loaded, failure]);
      } finally {
        wait.cancelWait = undefined;
        ready = undefined;
        clearTimeout(timeout);
        sourceListener?.remove();
      }
      if (!isCurrent()) return null;
    }
    return await extractFrame(player, failure);
  } finally {
    statusListener?.remove();
    player.release();
  }
}
