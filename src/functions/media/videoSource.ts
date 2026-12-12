import type { VideoSource } from "expo-video";
import { getMediaRequestHeaders } from "@/functions/media/mediaRequestUrl";

/** 動画URLをプログレッシブ再生用のsourceへ変換する。 */
function createVideoSource(url: string, useCaching: boolean): VideoSource {
  return {
    uri: url,
    headers: getMediaRequestHeaders(url),
    contentType: "progressive",
    useCaching,
  };
}

/** 拡張子が露出した動画URLを、ビューアー用のキャッシュ可能なsourceとして返す。 */
export function createDirectVideoSource(url: string): VideoSource {
  return createVideoSource(url, true);
}

/** サムネイル生成時のExoPlayer側の重複キャッシュ取得を避けるsourceを返す。 */
export function createVideoThumbnailSource(url: string): VideoSource {
  return createVideoSource(url, false);
}
