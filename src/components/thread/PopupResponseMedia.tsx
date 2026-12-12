import { memo, useMemo } from "react";
import type { MediaDisplaySettings } from "@/functions/media/mediaSettings";
import { extractMediaLinks } from "@/functions/media/mediaUrl";
import type { ResponseActionFlickPointerInput } from "@/functions/thread/responseActionFlick";
import { MediaThumbnailList } from "./MediaThumbnailList";
import { type PopupMediaVisibilityController, usePopupMediaActive } from "./PopupMediaVisibility";

type Props = {
  body: string;
  settings: MediaDisplaySettings;
  warningCount: number;
  revealedWarningMediaUrls: ReadonlySet<string>;
  onRevealWarningMedia: (url: string) => void;
  onBackgroundPress?: () => void;
  onBackgroundLongPress?: (event: ResponseActionFlickPointerInput) => void;
  onBackgroundLongPressMove?: (event: ResponseActionFlickPointerInput) => void;
  onBackgroundLongPressEnd?: (event: ResponseActionFlickPointerInput) => void;
  onBackgroundLongPressCancel?: () => void;
  deferPreviews: boolean;
  mediaRowIndex?: number;
  mediaVisibility?: PopupMediaVisibilityController;
};

/** ポップアップ内のレス本文からメディアを抽出し、通常表示と同じプレビューを表示する。 */
export const PopupResponseMedia = memo(function PopupResponseMedia({
  body,
  settings,
  warningCount,
  revealedWarningMediaUrls,
  onRevealWarningMedia,
  onBackgroundPress,
  onBackgroundLongPress,
  onBackgroundLongPressMove,
  onBackgroundLongPressEnd,
  onBackgroundLongPressCancel,
  deferPreviews,
  mediaRowIndex = 0,
  mediaVisibility,
}: Props) {
  const mediaLinks = useMemo(() => extractMediaLinks(body), [body]);
  const mediaActive = usePopupMediaActive(mediaVisibility, mediaRowIndex, mediaLinks.length > 0);
  if (mediaLinks.length === 0) return null;

  return (
    <MediaThumbnailList
      mediaLinks={mediaLinks}
      settings={settings}
      warningCount={warningCount}
      revealedWarningMediaUrls={revealedWarningMediaUrls}
      onRevealWarningMedia={onRevealWarningMedia}
      onBackgroundPress={onBackgroundPress}
      onBackgroundLongPress={onBackgroundLongPress}
      onBackgroundLongPressMove={onBackgroundLongPressMove}
      onBackgroundLongPressEnd={onBackgroundLongPressEnd}
      onBackgroundLongPressCancel={onBackgroundLongPressCancel}
      deferPreviews={deferPreviews}
      suspendPreviews={!mediaActive}
    />
  );
});
