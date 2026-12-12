/** レス内の通常メディアとアルバムを、同じビューアーの移動対象へ展開する。 */
import { loadImgurAlbumMedia } from "./imgurAlbum";
import type { MediaLink } from "./mediaUrl";

export type MediaViewerSelection = {
  mediaItems: MediaLink[];
  initialIndex: number;
};

/**
 * 表示を許可したメディアを本文順に展開し、タップした出現位置を維持する。
 * @param selectedIndex 入力一覧内でタップされた位置。同じURLの複数出現も区別する。
 * @returns 選択対象を取得できない場合はnull。他アルバムの失敗は残りの表示を妨げない。
 */
export async function resolveMediaViewerItems(
  mediaLinks: readonly MediaLink[],
  selectedIndex: number,
): Promise<MediaViewerSelection | null> {
  const groups = await Promise.all(
    mediaLinks.map(async (media) => {
      if (media.previewResolver === "imgurAlbum") {
        const items = await loadImgurAlbumMedia(media.url);
        return items.map((item) => ({ ...item, sourceUrl: media.url }));
      }
      return media.openInApp ? [media] : [];
    }),
  );
  if (!groups[selectedIndex]?.length) return null;
  return {
    mediaItems: groups.flat(),
    initialIndex: groups.slice(0, selectedIndex).reduce((count, items) => count + items.length, 0),
  };
}
