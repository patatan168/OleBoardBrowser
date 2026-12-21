import type { ComponentProps } from "react";
import { MediaThumbnailList } from "./MediaThumbnailList";
import { type PopupMediaVisibilityController, usePopupMediaActive } from "./PopupMediaVisibility";

type Props = Omit<ComponentProps<typeof MediaThumbnailList>, "suspendPreviews"> & {
  mediaRowIndex: number;
  mediaVisibility: PopupMediaVisibilityController;
};

/** 一覧の解析結果を使い、メディアがある行だけポップアップの可視範囲を購読する。 */
export function PopupResponseMedia({ mediaRowIndex, mediaVisibility, ...props }: Props) {
  const mediaActive = usePopupMediaActive(mediaVisibility, mediaRowIndex);
  return <MediaThumbnailList {...props} suspendPreviews={!mediaActive} />;
}
