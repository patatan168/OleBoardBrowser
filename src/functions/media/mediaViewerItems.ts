/** レス内の通常メディアとアルバムを、同じビューアーの移動対象へ展開する。 */
import { loadImgurAlbumMedia } from "./imgurAlbum";
import type { MediaLink } from "./mediaUrl";

export type MediaViewerSelection = {
  mediaItems: readonly MediaLink[];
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
  const selected = mediaLinks[selectedIndex];
  if (!selected || (!selected.openInApp && selected.previewResolver !== "imgurAlbum")) return null;
  if (mediaLinks.every((item) => item.openInApp && item.previewResolver !== "imgurAlbum")) {
    return { mediaItems: mediaLinks, initialIndex: selectedIndex };
  }

  // アルバムだけを並列取得し、同じURLが複数回登場しても取得は一度にまとめる。
  const albums = new Map<string, readonly MediaLink[]>();
  for (const item of mediaLinks) {
    if (item.previewResolver === "imgurAlbum") albums.set(item.url, []);
  }
  if (albums.size) {
    await Promise.all(
      Array.from(albums.keys(), async (url) => {
        const items = await loadImgurAlbumMedia(url);
        albums.set(
          url,
          items.map((item) => ({ ...item, sourceUrl: url })),
        );
      }),
    );
  }

  const mediaItems: MediaLink[] = [];
  let initialIndex = 0;
  for (const [index, item] of mediaLinks.entries()) {
    if (index === selectedIndex) initialIndex = mediaItems.length;
    if (item.previewResolver === "imgurAlbum") {
      for (const entry of albums.get(item.url) ?? []) mediaItems.push(entry);
    } else if (item.openInApp) {
      mediaItems.push(item);
    }
    if (index === selectedIndex && initialIndex === mediaItems.length) return null;
  }
  return { mediaItems, initialIndex };
}
