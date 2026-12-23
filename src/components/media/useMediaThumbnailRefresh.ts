/** サムネイルの再取得を表示対象と表示幅のライフサイクルに結び付ける。 */
import { useCallback, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { loadImgurAlbumPreviewUrl } from "@/functions/media/imgurAlbum";
import { shouldStopMediaAutoRetry } from "@/functions/media/mediaHttpFailure";
import type { MediaImageSizePolicy } from "@/functions/media/mediaImageSizePolicy";
import { assertMediaImageSizeAllowed } from "@/functions/media/mediaImageSizeProbe";
import { checksPreviewSizeOnDownload, repairMediaPreviewCache } from "@/functions/media/mediaPreviewCache";
import { forgetMediaPreviewFailure, rememberMediaPreviewFailure } from "@/functions/media/mediaPreviewFailureMemory";
import type { MediaLink } from "@/functions/media/mediaUrl";
import { getVideoThumbnailCacheKey, invalidateVideoThumbnail } from "@/functions/media/videoThumbnailMemory";

import { ThreadPreviewRequests } from "./ThreadPreviewRequests";

/** セルの再生成をまたいで同じスレッドの手動再取得を共有し、同じURLへの二重送信を防ぐ。 */
export function useMediaThumbnailRefresh(
  mediaLinks: readonly MediaLink[],
  width: number,
  imageSizePolicy: MediaImageSizePolicy,
  invalidateDimensions: (url: string) => void,
  threadRequests?: ThreadPreviewRequests | null,
) {
  // biome-ignore lint/correctness/useExhaustiveDependencies: スレッド外では一覧と幅ごとに独立した状態を使う。
  const requests = useMemo(() => threadRequests ?? new ThreadPreviewRequests(), [threadRequests, mediaLinks, width]);
  const active = useRef<ThreadPreviewRequests | null>(requests);
  useLayoutEffect(() => {
    active.current = requests;
    return () => {
      active.current = null;
    };
  }, [requests]);
  const row = useMemo(() => requests.observe(mediaLinks), [requests, mediaLinks]);
  const refreshByUrl = useSyncExternalStore(row.subscribe, row.snapshot, row.snapshot);

  /** 修復に成功したときだけ同じ表示に属するサムネイルを再マウントする。 */
  const refreshThumbnail = useCallback(
    async (media: MediaLink, onStart: () => void) => {
      const isCurrent = () => threadRequests != null || active.current === requests;
      if (!isCurrent() || !requests.beginRefresh(media.url)) return;
      let refreshed = false;
      let previewUrl = media.previewUrl;
      try {
        onStart();
        const resolvedPreviewUrl =
          media.previewResolver === "imgurAlbum" ? await loadImgurAlbumPreviewUrl(media.url) : null;
        if (!isCurrent()) return;

        if (media.previewResolver === "imgurAlbum" && !resolvedPreviewUrl) return;
        previewUrl = resolvedPreviewUrl ?? media.previewUrl;
        if (media.previewType === "video") {
          invalidateVideoThumbnail(media.previewUrl);
          forgetMediaPreviewFailure(getVideoThumbnailCacheKey(media.previewUrl));
        } else if (previewUrl) {
          if (!checksPreviewSizeOnDownload) await assertMediaImageSizeAllowed(previewUrl, imageSizePolicy);
          if (!isCurrent()) return;
          if (!(await repairMediaPreviewCache(previewUrl, imageSizePolicy))) return;
          if (isCurrent()) invalidateDimensions(previewUrl);
        }
        if (isCurrent() && resolvedPreviewUrl) forgetMediaPreviewFailure(resolvedPreviewUrl);
        refreshed = true;
      } catch (reason) {
        if (isCurrent() && shouldStopMediaAutoRetry(reason)) rememberMediaPreviewFailure(previewUrl, true);
        // 失敗表示や表示済みの画像を残し、再マウントによる同じURLへの二重取得を避ける。
      } finally {
        if (isCurrent()) {
          if (refreshed) {
            forgetMediaPreviewFailure(media.url);
            forgetMediaPreviewFailure(media.previewUrl);
          }
          requests.finishRefresh(media.url, refreshed);
        }
      }
    },
    [imageSizePolicy, invalidateDimensions, requests, threadRequests],
  );

  return { refreshByUrl, refreshThumbnail, requestPreview: requests.requestPreview };
}
