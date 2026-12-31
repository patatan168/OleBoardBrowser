/** レス内のメディアURLを分類し、プレビューとビューアーの表示先を決める。 */
import type { typeParseDat } from "../dat/parseDat.ts";
import {
  containsSchemeLessHttpUrl,
  HTTP_URL_PATTERN_SOURCE,
  matchHttpUrls,
  normalizeIncompleteHttpUrl,
  splitHttpUrlSuffix,
} from "../url/httpUrl.ts";

const EXACT_URL_PATTERN = new RegExp(`^(?:${HTTP_URL_PATTERN_SOURCE})$`, "iu");
// 印字可能なASCIIのうち、URL候補の区切りとなる引用符と山括弧だけを除く。
const EXACT_ASCII_HTTP_URL_PATTERN = /^h?ttps?:\/\/[!#-&(-;=?-~]+$/i;
const URL_SEPARATOR_PATTERN = /[\s<>"']/u;
const IMAGE_FORMAT_PATTERN = /^(?:apng|avif|bmp|gif|heic|ico|jpe?g|jfif|png|svg|webp)$/i;
const IMAGE_EXTENSION_PATTERN = /\.(?:apng|avif|bmp|gif|heic|ico|jpe?g|jfif|png|svg|webp)$/i;
const VIDEO_EXTENSION_PATTERN = /\.(?:m4v|mov|mp4|mpeg|mpg|webm)$/i;
// URL正規化で意味が変わり得る文字は精密判定へ残し、通常リンクだけを除外する。
const POSSIBLE_MEDIA_URL_PATTERN =
  /\.(?:apng|avif|bmp|gif|heic|ico|jpe?g|jfif|png|svg|webp|m4v|mov|mp4|mpeg|mpg|webm)|youtu|imgur|gyazo|format|fm=|[%\\\t\r\n\u0080-\uFFFF]/i;
// 正規化で拡張子が変わらない単純なパスだけを、高さ推定用の簡易判定へ渡す。
const DIRECT_IMAGE_PATH_PATTERN = /^https?:\/\/([a-z0-9.-]+)(?::[0-9]+)?(\/[a-z0-9_./~-]+)(?:[?#]|$)/i;
const YOUTUBE_MEDIA_HOST_PATTERN = /^(?:www\.)?(?:(?:m\.)?youtube\.com|youtu\.be)$/i;
const IMGUR_ALBUM_PATH_PATTERN = /^\/a\/([a-z0-9]{5,20})(?:\.[a-z0-9]{3,4})?\/?$/i;
const NEGATED_GORE_PATTERN = /グロ(?:くない|じゃない|ではない)/g;
const GORE_WARNING_PATTERN = /グロ(?!ーバル)/;

export type MediaLink = {
  url: string;
  /** アルバム内のメディアを開いた場合の元ページ。 */
  sourceUrl?: string;
  previewUrl: string;
  displayName?: string;
  type: "image" | "video";
  previewType: "image" | "video";
  openInApp: boolean;
  previewResolver?: "imgurAlbum";
  /** 取得サイズと描画領域を決めるYouTube動画の形式。 */
  youtubePoster?: "wide" | "shorts";
};

export type MediaLinkSummary = {
  hasImage: boolean;
  hasMedia: boolean;
};

export const MEDIA_LAYOUT_NONE = 0;
export const MEDIA_LAYOUT_VIDEO = 1;
export const MEDIA_LAYOUT_IMAGE = 2;

/** 初期高さへ必要なメディア種別。 */
export type MediaLayoutHint = typeof MEDIA_LAYOUT_NONE | typeof MEDIA_LAYOUT_VIDEO | typeof MEDIA_LAYOUT_IMAGE;

/**
 * HTTPメディアURLを同一ホスト・パスのHTTPS取得URLへ変換する。
 * @param url 画像または動画URL。
 * @returns HTTPの場合だけHTTPSへ変更したURL。
 */
export function getHttpsMediaUrl(url: string) {
  return url.replace(/^http:\/\//i, "https://");
}

/** YouTube URLから静止画取得に使う動画IDを取り出す。 */
function getYouTubeVideoId(url: URL) {
  const hostname = url.hostname.toLowerCase().replace(/^www\./, "");
  const validateVideoId = (value: string | null | undefined) =>
    value && /^[a-z0-9_-]{11}$/i.test(value) ? value : null;
  if (hostname === "youtu.be") return validateVideoId(url.pathname.split("/").filter(Boolean)[0]);
  if (hostname !== "youtube.com" && hostname !== "m.youtube.com") return null;
  if (url.pathname === "/watch") return validateVideoId(url.searchParams.get("v"));
  const [kind, videoId] = url.pathname.split("/").filter(Boolean);
  return kind === "shorts" || kind === "embed" || kind === "live" ? validateVideoId(videoId) : null;
}

/** 拡張子が省略された対応サービスの単一画像URLを、プレビュー用の直接URLへ変換する。 */
function getExtensionlessImagePreviewUrl(url: URL) {
  const hostname = url.hostname.toLowerCase().replace(/^www\./, "");
  const imageId = url.pathname.match(/^\/([a-z0-9]{5,20})\/?$/i)?.[1];
  if (!imageId) return null;

  if (hostname === "imgur.com" || hostname === "m.imgur.com" || hostname === "i.imgur.com") {
    return `https://i.imgur.com/${imageId}.jpg`;
  }
  if ((hostname === "gyazo.com" || hostname === "i.gyazo.com") && /^[a-f0-9]{32}$/i.test(imageId)) {
    return `https://i.gyazo.com/${imageId}.png`;
  }
  return null;
}

/** URLクエリで画像形式が明示された、拡張子なしの画像配信URLか判定する。 */
function hasImageFormatParameter(url: URL) {
  return [url.searchParams.get("format"), url.searchParams.get("fm")].some(
    (format) => format !== null && IMAGE_FORMAT_PATTERN.test(format),
  );
}

/** 静止サムネイルの対象形式を返す。通常URLは解析せず、エスケープは正規化後に判定する。 */
export function getExplicitAnimationFormat(rawUrl: string) {
  if (!/gif|apng|[%\t\n\r]/i.test(rawUrl)) return null;
  const hint = getImageAnimationHint(rawUrl);
  return hint === "gif" || hint === "apng" ? hint : null;
}

/** GIFまたはAPNGと明示された、一覧で静止サムネイルを使う画像か判定する。 */
export function isAnimatedImageUrl(rawUrl: string) {
  return getExplicitAnimationFormat(rawUrl) !== null;
}

/** 画像形式の指定を一度のURL解析で分類する。指定が競合した場合は静止画もあるGIFを優先する。 */
export function getImageAnimationHint(rawUrl: string): "gif" | "apng" | "candidate" | null {
  if (!/gif|png|webp|avif|[%\t\n\r]/i.test(rawUrl)) return null;
  try {
    const url = new URL(normalizeIncompleteHttpUrl(rawUrl));
    const extension = /\.(gif|apng|png|webp|avif)$/i.exec(url.pathname)?.[1]?.toLowerCase();
    if (extension === "gif") return "gif";
    const format = url.searchParams.get("format")?.toLowerCase();
    const fm = url.searchParams.get("fm")?.toLowerCase();
    if (format === "gif" || fm === "gif") return "gif";
    if (extension === "apng" || format === "apng" || fm === "apng") return "apng";
    return extension || /^(png|webp|avif)$/.test(format ?? "") || /^(png|webp|avif)$/.test(fm ?? "")
      ? "candidate"
      : null;
  } catch {
    return null;
  }
}

/** 実データのアニメーション判定が必要な画像URLかを、形式候補だけで絞り込む。 */
export function isAnimatedImageCandidateUrl(rawUrl: string) {
  return getImageAnimationHint(rawUrl) !== null;
}

/** Android標準のGIF表示へ渡せる、GIFとして明示されたURLか判定する。 */
export function isGifImageUrl(rawUrl: string) {
  return getImageAnimationHint(rawUrl) === "gif";
}

/** Imgurの公開アルバムURLか判定する。 */
function isImgurAlbumUrl(url: URL) {
  const hostname = url.hostname.toLowerCase().replace(/^www\./, "");
  return (hostname === "imgur.com" || hostname === "m.imgur.com") && IMGUR_ALBUM_PATH_PATTERN.test(url.pathname);
}

/** Xのtweet_video MP4に対応する公式静止サムネイルURLを返す。 */
function getXTweetVideoThumbnailUrl(url: URL) {
  if (
    (url.protocol !== "https:" && url.protocol !== "http:") ||
    url.hostname.toLowerCase() !== "video.twimg.com" ||
    url.port ||
    url.username ||
    url.password
  ) {
    return null;
  }
  const mediaId = url.pathname.match(/^\/tweet_video\/([a-z0-9_-]+)\.mp4$/i)?.[1];
  return mediaId ? `https://pbs.twimg.com/tweet_video_thumb/${mediaId}.jpg` : null;
}

/** 文末記号を分離済みのURLを分類し、種別だけが必要な場合はプレビュー情報を作らない。 */
function classifyMediaUrlCore(
  rawUrl: string,
  typeOnly: boolean,
  parsedUrl?: URL,
): MediaLink | MediaLink["type"] | null {
  const cleanedUrl = parsedUrl ? rawUrl : normalizeIncompleteHttpUrl(rawUrl);
  try {
    const url = parsedUrl ?? new URL(cleanedUrl);
    const youtubeId = getYouTubeVideoId(url);
    if (youtubeId) {
      if (typeOnly) return "video";
      return {
        url: cleanedUrl,
        youtubePoster: /^\/+shorts\//u.test(url.pathname) ? "shorts" : "wide",
        previewUrl: `https://i.ytimg.com/vi/${encodeURIComponent(youtubeId)}/hqdefault.jpg`,
        type: "video",
        previewType: "image",
        openInApp: false,
      };
    }

    const pathname = url.pathname.toLowerCase();
    if (isImgurAlbumUrl(url)) {
      if (typeOnly) return "image";
      return {
        url: cleanedUrl,
        previewUrl: cleanedUrl,
        type: "image",
        previewType: "image",
        openInApp: false,
        previewResolver: "imgurAlbum",
      };
    }
    const xTweetVideoThumbnailUrl = getXTweetVideoThumbnailUrl(url);
    if (xTweetVideoThumbnailUrl) {
      if (typeOnly) return "video";
      return {
        url: cleanedUrl,
        previewUrl: xTweetVideoThumbnailUrl,
        type: "video",
        previewType: "image",
        openInApp: true,
      };
    }
    if (IMAGE_EXTENSION_PATTERN.test(pathname)) {
      if (typeOnly) return "image";
      return {
        url: cleanedUrl,
        previewUrl: getHttpsMediaUrl(cleanedUrl),
        type: "image",
        previewType: "image",
        openInApp: true,
      };
    }
    if (/\.(?:gifv)$/i.test(pathname)) {
      if (typeOnly) return "video";
      return {
        url: cleanedUrl,
        previewUrl: getHttpsMediaUrl(cleanedUrl.replace(/\.gifv(?=\?|$)/i, ".mp4")),
        type: "video",
        previewType: "video",
        openInApp: true,
      };
    }
    if (VIDEO_EXTENSION_PATTERN.test(pathname)) {
      if (typeOnly) return "video";
      return {
        url: cleanedUrl,
        previewUrl: getHttpsMediaUrl(cleanedUrl),
        type: "video",
        previewType: "video",
        openInApp: true,
      };
    }

    const hostname = url.hostname.toLowerCase().replace(/^www\./, "");
    if (hasImageFormatParameter(url) && (hostname !== "pbs.twimg.com" || pathname.startsWith("/media/"))) {
      const isXMediaImage = hostname === "pbs.twimg.com" && pathname.startsWith("/media/");
      if (typeOnly) return "image";
      return {
        url: cleanedUrl,
        previewUrl: getHttpsMediaUrl(cleanedUrl),
        type: "image",
        previewType: "image",
        openInApp: isXMediaImage,
      };
    }
    const extensionlessImagePreviewUrl = getExtensionlessImagePreviewUrl(url);
    if (extensionlessImagePreviewUrl) {
      if (typeOnly) return "image";
      return {
        url: cleanedUrl,
        previewUrl: extensionlessImagePreviewUrl,
        type: "image",
        previewType: "image",
        openInApp: true,
      };
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * URLをサムネイル表示可能なメディアへ分類する。
 * @param rawUrl 判定するURL。
 * @returns 対応するメディア情報。対象外または不正なURLの場合はnull。
 */
export function classifyMediaUrl(rawUrl: string): MediaLink | null {
  return classifyMediaUrlCore(splitHttpUrlSuffix(rawUrl).url, false) as MediaLink | null;
}

/** メディアとして精密判定する必要があるURLか、書式から絞り込む。 */
export function mayBeMediaUrl(rawUrl: string): boolean {
  return POSSIBLE_MEDIA_URL_PATTERN.test(rawUrl);
}

/** メディア判定用の文末記号を除き、URLに変化がなければ解析結果を再利用する。 */
export function classifyParsedMediaUrlType(rawUrl: string, parsedUrl: URL): MediaLink["type"] | null {
  if (!mayBeMediaUrl(rawUrl)) return null;
  const { url } = splitHttpUrlSuffix(rawUrl);
  return classifyMediaUrlCore(url, true, url === rawUrl ? parsedUrl : undefined) as MediaLink["type"] | null;
}

/** 初期高さ用に、プレビューURLを生成せず画像・動画の種別だけを返す。 */
export function classifyMediaUrlType(rawUrl: string): MediaLink["type"] | null {
  if (!mayBeMediaUrl(rawUrl)) return null;
  const directPath = DIRECT_IMAGE_PATH_PATTERN.exec(rawUrl);
  if (
    directPath &&
    IMAGE_EXTENSION_PATTERN.test(directPath[2]) &&
    !YOUTUBE_MEDIA_HOST_PATTERN.test(directPath[1]) &&
    URL.canParse?.(rawUrl)
  ) {
    return "image";
  }
  return classifyMediaUrlCore(rawUrl, true) as MediaLink["type"] | null;
}

/**
 * レス本文から対応している画像・動画URLを出現順に取り出す。
 * @param body 表示用に整形されたレス本文。
 * @returns 重複を除いたメディアリンク一覧。
 */
export function extractMediaLinks(body: string): MediaLink[] {
  let seen: Set<string> | undefined;
  const links: MediaLink[] = [];
  for (const match of matchHttpUrls(body)) {
    if (!mayBeMediaUrl(match[0])) continue;
    const media = classifyMediaUrlCore(match[0], false) as MediaLink | null;
    if (!media || seen?.has(media.url)) continue;
    seen ??= new Set();
    seen.add(media.url);
    links.push(media);
  }
  return links;
}

/**
 * レス高の初期推定向けに、対応メディアと画像の有無だけを軽量に判定する。
 * URL一覧や重複排除Setを保持せず、画像を1件見つけた時点で走査を終了する。
 *
 * @param body 未整形のレス本文。
 * @returns 対応メディアと画像を含むかどうか。
 */
export function summarizeMediaLinks(body: string): MediaLinkSummary {
  if (!body.includes("://") && !containsSchemeLessHttpUrl(body)) return { hasImage: false, hasMedia: false };

  let hasMedia = false;
  for (const match of matchHttpUrls(body)) {
    const mediaType = classifyMediaUrlType(match[0]);
    if (!mediaType) continue;
    hasMedia = true;
    if (mediaType === "image") return { hasImage: true, hasMedia: true };
  }
  return { hasImage: false, hasMedia };
}

/** メディア要約を、初期高さ計算で直接比較できる整数へ変換する。 */
export function createMediaLayoutHint(summary: MediaLinkSummary): MediaLayoutHint {
  if (summary.hasImage) return MEDIA_LAYOUT_IMAGE;
  return summary.hasMedia ? MEDIA_LAYOUT_VIDEO : MEDIA_LAYOUT_NONE;
}

/** native・永続化境界から受け取ったメディア種別を検証する。 */
export function isMediaLayoutHint(value: unknown): value is MediaLayoutHint {
  return value === MEDIA_LAYOUT_NONE || value === MEDIA_LAYOUT_VIDEO || value === MEDIA_LAYOUT_IMAGE;
}

/**
 * nativeが抽出したUTF-16範囲だけを既存のURL分類へ渡し、本文全体の正規表現走査を省く。
 * @param body 表示用に整形済みのレス本文。
 * @param ranges URLの開始位置と終了直後を交互に並べた配列。
 * @param knownImages 同じDAT内で画像と確定したURLの再利用先。本文側の境界は毎回確認する。
 * @returns URL範囲が正しければメディア要約、不正ならnull。
 */
export function summarizeMediaLinksFromRanges(
  body: string,
  ranges: readonly number[],
  knownImages?: Set<string>,
): MediaLinkSummary | null {
  if (ranges.length % 2 !== 0) return null;
  let hasMedia = false;
  let previousEnd = 0;
  for (let index = 0; index < ranges.length; index += 2) {
    const start = ranges[index];
    const end = ranges[index + 1];
    if (
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(end) ||
      start === undefined ||
      end === undefined ||
      start < previousEnd ||
      start < 0 ||
      end <= start ||
      end > body.length
    ) {
      return null;
    }
    const raw = body.slice(start, end);
    const isolated = start === 0 || URL_SEPARATOR_PATTERN.test(body.charAt(start - 1));
    if (isolated && knownImages?.has(raw)) return { hasImage: true, hasMedia: true };
    const { url: candidate, suffix } = splitHttpUrlSuffix(raw);
    if (!EXACT_ASCII_HTTP_URL_PATTERN.test(candidate) && !EXACT_URL_PATTERN.test(candidate)) return null;
    // nativeの広い範囲が複数URLを含む場合は、本文側で括弧を区切って再抽出する。
    if (suffix.includes("://")) return null;
    const mediaType = classifyMediaUrlType(candidate);
    if (mediaType === "image") {
      // 区切り直後の画像は、手前のスキーム省略URLの一部にはならない。
      if (!isolated && containsSchemeLessHttpUrl(body)) return null;
      if (knownImages && knownImages.size < 64 && raw.length <= 512) knownImages.add(raw);
      return { hasImage: true, hasMedia: true };
    }
    if (mediaType) hasMedia = true;
    previousEnd = end;
  }
  // 他のメディアや画像が省略URLの範囲にあるかもしれない場合は、本文から抽出する。
  return containsSchemeLessHttpUrl(body) ? null : { hasImage: false, hasMedia };
}

/**
 * レス本文が画像を避けるための注意報告を含むか判定する。
 * @param body 判定するレス本文。
 * @returns グロなどの注意語を含む場合はtrue。
 */
export function hasNegativeMediaWarning(body: string) {
  // 固定語は文字列検索で判定し、否定形と「グローバル」の除外だけを正規表現に任せる。
  const hasGoreWord = body.includes("グロ");
  const text = hasGoreWord ? body.replace(NEGATED_GORE_PATTERN, "") : body;
  if (hasGoreWord && GORE_WARNING_PATTERN.test(text)) return true;
  return (
    text.includes("死ね") ||
    text.includes("閲覧注意") ||
    text.includes("見るな") ||
    text.includes("見ない方がいい") ||
    text.includes("見ないほうがいい") ||
    text.includes("開くな") ||
    text.includes("死体") ||
    text.includes("蓮コラ") ||
    text.includes("スカトロ") ||
    text.includes("ブラクラ")
  );
}

/**
 * 各レスへ付いた注意報告数をレスアンカーから集計する。
 * 同じレスから同じ対象へのアンカーが複数あっても1件として数える。
 * @param items スレッド内の全レス。
 * @returns 対象レス番号と注意報告数の対応表。
 */
export function countNegativeMediaWarnings(items: readonly typeParseDat[]) {
  const counts = new Map<number, number>();
  for (const item of items) {
    if (!item.negativeWarningTargets) continue;
    for (const target of item.negativeWarningTargets) {
      counts.set(target, (counts.get(target) ?? 0) + 1);
    }
  }
  return counts;
}
