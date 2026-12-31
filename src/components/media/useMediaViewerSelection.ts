/** 非同期のアルバム解決と、閉じる・別レスへの切替・連打の競合を管理する。 */
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { MediaLink } from "@/functions/media/mediaUrl";
import { type MediaViewerSelection, resolveMediaViewerItems } from "@/functions/media/mediaViewerItems";

/** レスの差し替えでは閉じ、回転による寸法変更では開いているビューアーを維持する。 */
export function useMediaViewerSelection(mediaLinks: readonly MediaLink[], thumbnailWidth: number) {
  const [selection, setSelection] = useState<MediaViewerSelection | null>(null);
  const [openingUrl, setOpeningUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const requestRef = useRef(0);
  const identityRef = useRef({ mediaLinks, thumbnailWidth });

  /** 未完了の取得結果を無効化し、ビューアーを閉じる。 */
  const close = useCallback(() => {
    requestRef.current += 1;
    setSelection(null);
    setOpeningUrl(null);
    setError(null);
  }, []);

  useLayoutEffect(() => {
    const previous = identityRef.current;
    identityRef.current = { mediaLinks, thumbnailWidth };
    if (previous.mediaLinks !== mediaLinks) close();
    else if (previous.thumbnailWidth !== thumbnailWidth) {
      setOpeningUrl(null);
      setError(null);
    }
    return () => {
      requestRef.current += 1;
    };
  }, [mediaLinks, thumbnailWidth, close]);

  /** 最後にタップされた対象だけを開き、古いレスや閉じたビューアーを再表示しない。 */
  const open = useCallback(async (allowedLinks: readonly MediaLink[], selectedIndex: number) => {
    const request = ++requestRef.current;
    setOpeningUrl(allowedLinks[selectedIndex]?.url ?? null);
    setError(null);
    try {
      const next = await resolveMediaViewerItems(allowedLinks, selectedIndex);
      if (request !== requestRef.current) return;
      setSelection(next);
      if (!next) setError("画像を取得できませんでした。もう一度タップしてください");
    } catch {
      if (request === requestRef.current) setError("画像を取得できませんでした。もう一度タップしてください");
    } finally {
      if (request === requestRef.current) setOpeningUrl(null);
    }
  }, []);

  return { selection, openingUrl, error, open, close };
}
