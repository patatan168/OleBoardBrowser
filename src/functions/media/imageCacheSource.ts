/** 画像原本・修復画像・静止サムネイルで共通のキャッシュ参照規則。 */
import type { ImageSource } from "expo-image";

/** 元の取得先とヘッダーを維持し、端末内のキャッシュキーだけを切り替える。 */
export function withImageCacheKey(source: string | ImageSource, cacheKey: string): ImageSource {
  return typeof source === "string" ? { uri: source, cacheKey } : { ...source, cacheKey };
}

/** 再取得した画像では、URLよりも修復済みキーを優先する。 */
export function getImageCacheKey(source: string | ImageSource, url: string) {
  return typeof source === "string" ? source : (source.cacheKey ?? source.uri ?? url);
}

/** 形式判定用にパス末尾の短い英数字の拡張子だけを保存先へ引き継ぐ。 */
export function getImageCacheExtension(uri: string) {
  try {
    return new URL(uri).pathname.match(/\.[a-zA-Z0-9]{1,8}$/)?.[0].toLowerCase() ?? ".image";
  } catch {
    return ".image";
  }
}

/** ネイティブキャッシュの絶対パスをデコーダー用のfile URIに揃える。 */
export function toLocalFileUri(path: string) {
  return path.startsWith("/") ? `file://${path}` : path;
}

export const STATIC_THUMBNAIL_MAX_PIXELS = 512;
const STATIC_THUMBNAIL_CACHE_VERSION = 3;

/** GIF/APNGの静止サムネイルを元画像キャッシュと衝突しないキーへ分離する。 */
export function getAnimatedImageThumbnailCacheKey(url: string) {
  return `${url}#ole-static-animated-thumbnail-v${STATIC_THUMBNAIL_CACHE_VERSION}-${STATIC_THUMBNAIL_MAX_PIXELS}`;
}
