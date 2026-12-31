import type { MediaLink } from "./mediaUrl.ts";

/** サムネイル画像を引いて表示するときの最小倍率。 */
export const MIN_ADAPTIVE_THUMBNAIL_SCALE = 0.5;
/** サムネイル表示の最大倍率。 */
export const MAX_ADAPTIVE_THUMBNAIL_SCALE = 1;
/** 比率差が大きいときに適用する、可読性向上の最大表示倍率補正。 */
export const ADAPTIVE_THUMBNAIL_READING_BOOST = 0.11;
/** 枠より縦長の画像で拡大補正を開始する、枠に対する縦横比の一致度。 */
const TALL_THUMBNAIL_BOOST_START = 0.6;
/** 縦長画像の補正が最大に達する一致度。間の狭い範囲で補正を強める。 */
const TALL_THUMBNAIL_BOOST_END = 0.375;
const PATH_EXTENSION_PATTERN = /\.[a-z0-9]+$/iu;
// IDNA・percent・改行の正規化はURLパーサーへ残し、無関係な通常画像だけを先に外す。
const POSSIBLE_YOUTUBE_URL_PATTERN = /youtu|ytimg|xn--|[%\t\r\n\u0080-\uFFFF]/i;

export type ThumbnailDimensions = { url: string; width: number; height: number };

/** デコード結果と表示枠のどちらにも有効な、正の有限寸法だけを受け付ける。 */
function hasValidSize(width: number, height: number) {
  return width > 0 && height > 0 && Number.isFinite(width) && Number.isFinite(height);
}

/**
 * 同じURLの最初の有効寸法を保持し、デコード寸法と描画寸法の相互更新を防ぐ。
 * @param current 現在の画像寸法。再取得時はnullを渡して更新する。
 * @param url 読み込んだ画像URL。
 * @param width 読み込みイベントの幅。
 * @param height 読み込みイベントの高さ。
 * @returns 保持済み寸法、または新しい有効寸法。不正寸法で未確定ならnull。
 */
export function getStableThumbnailDimensions(
  current: ThumbnailDimensions | null,
  url: string,
  width: number,
  height: number,
): ThumbnailDimensions | null {
  if (current?.url === url) return current;
  if (!hasValidSize(width, height)) return null;
  return { url, width, height };
}

/** 配信候補の選択と縮小デコードに、実際に描画する高さを使う。 */
export function getPosterHeight(format: MediaLink["youtubePoster"], width: number, height: number) {
  return format === "wide" ? (width * 9) / 16 : height;
}

const YOUTUBE_POSTERS = [
  [320, 180, "mqdefault"],
  [480, 360, "hqdefault"],
  [640, 480, "sddefault"],
  [1280, 720, "maxresdefault"],
] as const;

/** Androidの動画サムネイル枠を満たす最小のYouTube配信サイズを選ぶ。 */
export function getYouTubePosterUrl(url: string, widthPx: number, heightPx: number): string {
  if (!(widthPx > 0 && heightPx > 0) || !/^https:\/\/i\.ytimg\.com\/vi\/[a-zA-Z0-9_-]{11}\/hqdefault\.jpg$/u.test(url))
    return url;
  const poster = YOUTUBE_POSTERS.find(([w, h]) => w >= widthPx && h >= heightPx) ?? YOUTUBE_POSTERS[3];
  return url.replace("hqdefault.jpg", `${poster[2]}.jpg`);
}

const YOUTUBE_PLACEHOLDER_WIDTH = 120;
const YOUTUBE_PLACEHOLDER_HEIGHT = 90;

/** Androidのcover縮小で通常画像が代替画像と同寸にならない枠だけ、縮小デコードを許可する。 */
export function canDownscaleYouTubePoster(widthPx: number, heightPx: number) {
  return Math.floor(widthPx) > YOUTUBE_PLACEHOLDER_WIDTH && Math.floor(heightPx) > YOUTUBE_PLACEHOLDER_HEIGHT;
}

/** hqdefaultで取得失敗時に返る代替画像の寸法。通常の画像や低解像度版には適用しない。 */
export function isYouTubePlaceholder(width: number, height: number) {
  return width === YOUTUBE_PLACEHOLDER_WIDTH && height === YOUTUBE_PLACEHOLDER_HEIGHT;
}

/**
 * YouTube動画URL、または黒帯を含むhqdefault画像を枠いっぱいの表示対象として判定する。
 * @param rawUrl 判定するサムネイルURL。
 * @returns 動画URLか、公式配信ホストのhqdefault画像ならtrue。
 */
export function isYouTubeThumbnailUrl(rawUrl: string) {
  if (!POSSIBLE_YOUTUBE_URL_PATTERN.test(rawUrl)) return false;
  try {
    const parsedUrl = new URL(rawUrl);
    const hostname = parsedUrl.hostname.toLowerCase();
    const pathname = parsedUrl.pathname;

    return (
      (/^i\d*\.ytimg\.com$/u.test(hostname) && /^\/(?:vi|vi_webp)\/[^/]+\/hqdefault\.(?:jpg|webp)$/u.test(pathname)) ||
      hostname === "youtu.be" ||
      ((hostname === "youtube.com" || hostname === "www.youtube.com" || hostname === "m.youtube.com") &&
        /^\/(?:watch|live\/[^/]+|shorts\/[^/]+|embed\/[^/]+)/u.test(pathname))
    );
  } catch {
    return false;
  }
}

/**
 * URLパス末尾が拡張子で終わっているかを判定する。
 * @param rawUrl 判定するURL文字列。
 * @returns パス末尾が拡張子に見える場合はtrue。
 */
export function hasPathExtension(rawUrl: string) {
  try {
    const basename = new URL(rawUrl).pathname.split("/").at(-1);
    return basename ? PATH_EXTENSION_PATTERN.test(basename) : false;
  } catch {
    return false;
  }
}

/** contain表示がcover表示に対して占める倍率を返す。 */
function getContainScale(sourceAspectRatio: number, frameAspectRatio: number) {
  return Math.min(sourceAspectRatio / frameAspectRatio, frameAspectRatio / sourceAspectRatio);
}

/** cover基準の倍率をサムネイルの表示範囲に収める。 */
function clampAdaptiveThumbnailScale(containScale: number) {
  return Math.max(MIN_ADAPTIVE_THUMBNAIL_SCALE, Math.min(MAX_ADAPTIVE_THUMBNAIL_SCALE, containScale));
}

/**
 * cover表示を縦横比に応じてcontainへ近づけ、縮小しすぎない倍率を返す。
 * @param sourceWidth 元画像の幅。
 * @param sourceHeight 元画像の高さ。
 * @param frameWidth サムネイル枠の幅。
 * @param frameHeight サムネイル枠の高さ。
 * @returns cover表示を1とする、0.5から1までの表示倍率。
 */
export function getAdaptiveThumbnailScale(
  sourceWidth: number,
  sourceHeight: number,
  frameWidth: number,
  frameHeight: number,
) {
  if (!hasValidSize(sourceWidth, sourceHeight) || !hasValidSize(frameWidth, frameHeight)) return 1;

  return clampAdaptiveThumbnailScale(getContainScale(sourceWidth / sourceHeight, frameWidth / frameHeight));
}

/**
 * contain表示を基準に、比率が近いほど全体表示、離れるほど可読性を優先する倍率を返す。
 * 枠より縦長なら比率の一致度0.6〜0.375、横長なら1〜0.5の間で補正を0〜11%へ増やす。
 * @param sourceWidth 元画像の幅。
 * @param sourceHeight 元画像の高さ。
 * @param frameWidth サムネイル枠の幅。
 * @param frameHeight サムネイル枠の高さ。
 * @returns contain画像へ適用する1以上の拡大倍率。cover基準の下限50%を補正し、不正寸法は1。
 */
export function getAdaptiveThumbnailZoom(
  sourceWidth: number,
  sourceHeight: number,
  frameWidth: number,
  frameHeight: number,
) {
  if (!hasValidSize(sourceWidth, sourceHeight) || !hasValidSize(frameWidth, frameHeight)) return 1;

  const sourceAspectRatio = sourceWidth / sourceHeight;
  const frameAspectRatio = frameWidth / frameHeight;
  const containScale = getContainScale(sourceAspectRatio, frameAspectRatio);
  const adaptiveScale = clampAdaptiveThumbnailScale(containScale);
  const isTallerThanFrame = sourceAspectRatio < frameAspectRatio;
  const boostStart = isTallerThanFrame ? TALL_THUMBNAIL_BOOST_START : 1;
  const boostEnd = isTallerThanFrame ? TALL_THUMBNAIL_BOOST_END : MIN_ADAPTIVE_THUMBNAIL_SCALE;
  const ratioDifference = Math.max(0, Math.min(1, (boostStart - containScale) / (boostStart - boostEnd)));
  // smoothstepで、補正の開始点と最大補正への到達時に倍率が急に飛ぶことを防ぐ。
  const readingBoost = ADAPTIVE_THUMBNAIL_READING_BOOST * ratioDifference ** 2 * (3 - 2 * ratioDifference);
  const boostedScale = Math.min(MAX_ADAPTIVE_THUMBNAIL_SCALE, adaptiveScale * (1 + readingBoost));
  return Math.max(1, boostedScale / containScale);
}

/**
 * 補正後の寸法を画像ビューへ渡し、縮小済み画像のtransform再拡大によるぼやけを防ぐ。
 * @param frameWidth サムネイル枠の幅。
 * @param frameHeight サムネイル枠の高さ。
 * @param zoom getAdaptiveThumbnailZoomで求めた倍率。
 * @returns 枠の中央に配置する画像の絶対レイアウト。外側の枠寸法は変更しない。
 */
export function getThumbnailZoomLayout(frameWidth: number, frameHeight: number, zoom: number) {
  const width = frameWidth * zoom;
  const height = frameHeight * zoom;
  return {
    position: "absolute" as const,
    width,
    height,
    left: (frameWidth - width) / 2,
    top: (frameHeight - height) / 2,
    right: "auto" as const,
    bottom: "auto" as const,
  };
}
