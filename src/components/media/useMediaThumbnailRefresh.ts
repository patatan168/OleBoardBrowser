/** サムネイルの再取得を表示対象と表示幅のライフサイクルに結び付ける。 */
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { loadImgurAlbumPreviewUrl } from "@/functions/media/imgurAlbum";
import type { MediaImageSizePolicy } from "@/functions/media/mediaImageSizePolicy";
import { assertMediaImageSizeAllowed } from "@/functions/media/mediaImageSizeProbe";
import { repairMediaPreviewCache } from "@/functions/media/mediaPreviewCache";
import { forgetMediaPreviewFailure } from "@/functions/media/mediaPreviewFailureMemory";
import type { MediaLink } from "@/functions/media/mediaUrl";
import { invalidateVideoThumbnail } from "@/functions/media/videoThumbnailMemory";

type RefreshState = { version: number; refreshing: boolean };
type RefreshScope = { mediaLinks: readonly MediaLink[]; width: number; urls: Set<string> };

/**
 * 同じ表示内でURLごとの再取得を直列に行い、古い表示の完了を破棄する。
 * @param mediaLinks 現在の表示対象。配列が変われば、以前の再取得を無効にする。
 * @param width サムネイルの表示幅。幅が変われば表示用の再取得状態を初期化する。
 * @param imageSizePolicy 画像再取得に適用するサイズ制限。
 * @param invalidateDimensions キャッシュ修復後に旧画像の寸法を破棄する処理。
 */
export function useMediaThumbnailRefresh(
  mediaLinks: readonly MediaLink[],
  width: number,
  imageSizePolicy: MediaImageSizePolicy,
  invalidateDimensions: (url: string) => void,
) {
  const activeScope = useRef<RefreshScope | null>(null);
  const previousIdentity = useRef({ mediaLinks, width });
  const [refreshByUrl, setRefreshByUrl] = useState<ReadonlyMap<string, RefreshState>>(() => new Map());
  useLayoutEffect(() => {
    activeScope.current = { mediaLinks, width, urls: new Set() };
    const previous = previousIdentity.current;
    if (previous.mediaLinks !== mediaLinks || previous.width !== width) {
      previousIdentity.current = { mediaLinks, width };
      setRefreshByUrl((current) => (current.size === 0 ? current : new Map()));
    }
    return () => {
      activeScope.current = null;
    };
  }, [mediaLinks, width]);

  /** 修復の終了後、同じ表示に属するサムネイルを再マウントする。 */
  const refreshThumbnail = useCallback(
    async (media: MediaLink, onStart: () => void) => {
      const active = activeScope.current;
      if (!active || active.mediaLinks !== mediaLinks || active.width !== width || active.urls.has(media.url)) return;
      const isCurrent = () => activeScope.current === active;
      active.urls.add(media.url);
      setRefreshByUrl((current) =>
        new Map(current).set(media.url, { version: current.get(media.url)?.version ?? 0, refreshing: true }),
      );
      try {
        onStart();
        const resolvedPreviewUrl =
          media.previewResolver === "imgurAlbum" ? await loadImgurAlbumPreviewUrl(media.url) : null;
        if (!isCurrent()) return;
        if (resolvedPreviewUrl) forgetMediaPreviewFailure(resolvedPreviewUrl);
        const previewUrl = resolvedPreviewUrl ?? media.previewUrl;
        if (media.previewType === "video") {
          invalidateVideoThumbnail(media.previewUrl);
        } else if (previewUrl) {
          await assertMediaImageSizeAllowed(previewUrl, imageSizePolicy);
          if (!isCurrent()) return;
          await repairMediaPreviewCache(previewUrl);
          if (isCurrent()) invalidateDimensions(previewUrl);
        }
      } catch {
        // 修復できなかった場合も再マウントし、通常の読み込み経路で再取得する。
      } finally {
        active.urls.delete(media.url);
        if (isCurrent()) {
          forgetMediaPreviewFailure(media.url);
          forgetMediaPreviewFailure(media.previewUrl);
          setRefreshByUrl((current) =>
            new Map(current).set(media.url, { version: (current.get(media.url)?.version ?? 0) + 1, refreshing: false }),
          );
        }
      }
    },
    [imageSizePolicy, invalidateDimensions, mediaLinks, width],
  );

  return { refreshByUrl, refreshThumbnail };
}
