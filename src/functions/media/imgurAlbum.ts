/** 公開アルバムの本文メディアを解決し、サムネイルとビューアーで取得結果を共有する。 */
import { Platform } from "react-native";
import { isManualRetryStatus } from "@/functions/media/mediaHttpFailure";
import { rememberMediaPreviewFailure } from "@/functions/media/mediaPreviewFailureMemory";
import type { MediaLink } from "./mediaUrl";

const IMGUR_IMAGE_EXTENSION_PATTERN = /\.(?:avif|gif|jpe?g|png|webp)$/i;
const IMGUR_ALBUM_PATH_PATTERN = /^\/a\/([a-z0-9]{5,20})(?:\.[a-z0-9]{3,4})?\/?$/i;
type AlbumData = { mediaItems: MediaLink[]; previewUrl: string | null };
const previewPromiseCache = new Map<string, Promise<AlbumData>>();
const MAX_PREVIEW_CACHE_ENTRIES = 128;

/** 解決済みアルバムを挿入順で整理し、訪問スレッド数に比例した増加を防ぐ。 */
function rememberPreview(canonicalAlbumUrl: string, request: Promise<AlbumData>) {
  previewPromiseCache.delete(canonicalAlbumUrl);
  previewPromiseCache.set(canonicalAlbumUrl, request);
  while (previewPromiseCache.size > MAX_PREVIEW_CACHE_ENTRIES) {
    const oldest = previewPromiseCache.keys().next().value;
    if (oldest === undefined) break;
    previewPromiseCache.delete(oldest);
  }
}

/** モバイル・www形式を、リダイレクトなしで取得できるImgurアルバムURLへ統一する。 */
function getCanonicalImgurAlbumUrl(albumUrl: string) {
  try {
    const url = new URL(albumUrl);
    if (!/^https?:$/.test(url.protocol) || !/^(?:www\.|m\.)?imgur\.com$/i.test(url.hostname)) return null;
    const albumId = url.pathname.match(IMGUR_ALBUM_PATH_PATTERN)?.[1];
    return albumId ? `https://imgur.com/a/${albumId}` : null;
  } catch {
    return null;
  }
}

/** HTML属性でURLに使われる基本的な文字参照を復元する。 */
function decodeHtmlAttribute(value: string) {
  return value
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#(?:39|x27);/gi, "'")
    .replace(/&#(?:47|x2f);/gi, "/");
}

/** metaタグから指定属性の値を取り出す。 */
function getMetaAttribute(tag: string, attribute: string) {
  const escapedAttribute = attribute.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = tag.match(new RegExp(`\\b${escapedAttribute}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
  return match?.[1] ?? match?.[2] ?? match?.[3] ?? null;
}

/**
 * ImgurアルバムHTMLから、先頭画像として公開されたOG画像URLを取り出す。
 * @param html ImgurアルバムページのHTML。
 * @returns 検証済みのi.imgur.com画像URL。取得できない場合はnull。
 */
export function extractImgurAlbumPreviewUrl(html: string) {
  const metaTags = html.match(/<meta\b[^>]*>/gi) ?? [];
  for (const metadataName of ["og:image", "twitter:image"]) {
    const tag = metaTags.find((candidate) => {
      const name = getMetaAttribute(candidate, "property") ?? getMetaAttribute(candidate, "name");
      return name?.toLowerCase() === metadataName;
    });
    const content = tag ? getMetaAttribute(tag, "content") : null;
    if (!content) continue;

    try {
      const imageUrl = new URL(decodeHtmlAttribute(content));
      if (
        imageUrl.protocol === "https:" &&
        imageUrl.hostname.toLowerCase() === "i.imgur.com" &&
        IMGUR_IMAGE_EXTENSION_PATTERN.test(imageUrl.pathname)
      ) {
        return imageUrl.toString();
      }
    } catch {}
  }
  return null;
}

/**
 * アルバム本文の配信URLだけをビューアー用メディアへ変換する。
 * @returns 未対応形式や外部ホストはnull。
 */
function createAlbumMedia(rawUrl: unknown): MediaLink | null {
  if (typeof rawUrl !== "string") return null;
  try {
    const url = new URL(rawUrl);
    if (url.protocol !== "https:" || url.hostname !== "i.imgur.com" || url.username || url.password || url.port) {
      return null;
    }
    const type = /\.(?:mp4|webm)$/i.test(url.pathname) ? "video" : "image";
    if (type === "image" && !IMGUR_IMAGE_EXTENSION_PATTERN.test(url.pathname)) return null;
    return { url: url.toString(), previewUrl: url.toString(), type, previewType: type, openInApp: true };
  } catch {
    return null;
  }
}

/** 本文一覧のないページでも、OG動画・動画配信URLを表紙画像より優先して採用する。 */
function extractImgurAlbumVideo(html: string): MediaLink | null {
  const tags = html.match(/<meta\b[^>]*>/gi) ?? [];
  for (const name of ["og:video:secure_url", "og:video", "twitter:player:stream"]) {
    for (const tag of tags) {
      const property = getMetaAttribute(tag, "property") ?? getMetaAttribute(tag, "name");
      if (property?.toLowerCase() !== name) continue;
      const content = getMetaAttribute(tag, "content");
      const media = content ? createAlbumMedia(decodeHtmlAttribute(content)) : null;
      if (media?.type === "video") return media;
    }
  }
  return null;
}

/** 埋込データの文字列を評価せずに復元する。JSONにないJavaScriptの引用符エスケープも扱う。 */
function parsePostData(html: string): { id?: unknown; media?: unknown } | null {
  const literal = html.match(/\bwindow\.postDataJSON\s*=\s*("(?:\\[\s\S]|[^"\\])*")/)?.[1];
  if (!literal) return null;
  try {
    const jsonLiteral = literal.replace(/\\([\s\S])/g, (escaped, character: string) =>
      character === "'" ? "'" : escaped,
    );
    const post: unknown = JSON.parse(JSON.parse(jsonLiteral));
    return post !== null && typeof post === "object" ? post : null;
  } catch {
    return null;
  }
}

/**
 * 公開ページの本文一覧を順序どおり抽出し、表紙・アバター・関連投稿を混入させない。
 * @param albumId 指定時は取得対象の投稿IDと一致するデータだけを採用する。
 * @returns 画像・動画の一覧。埋込データがないページはOG動画、次にOG画像を採用する。
 */
export function extractImgurAlbumMedia(html: string, albumId?: string): MediaLink[] {
  const post = parsePostData(html);
  if (post && albumId && post.id !== albumId) return [];
  const items: MediaLink[] = [];
  const seen = new Set<string>();
  if (Array.isArray(post?.media)) {
    for (const entry of post.media) {
      const item = createAlbumMedia(entry?.url);
      if (!item || seen.has(item.url)) continue;
      seen.add(item.url);
      items.push(item);
    }
    return items;
  }
  const video = extractImgurAlbumVideo(html);
  if (video) return [video];
  const preview = createAlbumMedia(extractImgurAlbumPreviewUrl(html));
  return preview ? [preview] : [];
}

/**
 * Imgurアルバムの画像・動画一覧を取得し、同じアルバムへの重複リクエストを抑止する。
 * @param albumUrl 公開ImgurアルバムURL。
 * @returns 本文順のメディア一覧と静止画プレビュー。失敗した取得はキャッシュしない。
 */
async function loadImgurAlbum(albumUrl: string): Promise<AlbumData> {
  const canonicalAlbumUrl = getCanonicalImgurAlbumUrl(albumUrl);
  const empty: AlbumData = { mediaItems: [], previewUrl: null };
  if (!canonicalAlbumUrl) return empty;

  const cached = previewPromiseCache.get(canonicalAlbumUrl);
  if (cached) {
    rememberPreview(canonicalAlbumUrl, cached);
    return cached;
  }

  const requestUrl = Platform.OS === "web" ? `/proxy?url=${encodeURIComponent(canonicalAlbumUrl)}` : canonicalAlbumUrl;
  const albumId = canonicalAlbumUrl.split("/").at(-1);
  /** 一時的な通信失敗を空の取得結果にし、再取得時はHTTPキャッシュを迂回する。 */
  const fetchOnce = async (retry: boolean): Promise<AlbumData | null> => {
    try {
      const response = await fetch(requestUrl, {
        headers: { Accept: "text/html" },
        cache: retry ? "reload" : undefined,
      });
      if (isManualRetryStatus(response.status)) {
        rememberMediaPreviewFailure(albumUrl, true);
        return null;
      }
      if (!response.ok) return empty;
      const html = await response.text();
      const mediaItems = extractImgurAlbumMedia(html, albumId);
      const previewUrl =
        extractImgurAlbumPreviewUrl(html) ?? mediaItems.find((item) => item.type === "image")?.previewUrl ?? null;
      return { mediaItems, previewUrl };
    } catch {
      return empty;
    }
  };
  const request = fetchOnce(false).then(async (first) => {
    if (!first) return empty;
    if (first.previewUrl || first.mediaItems.length > 0) return first;
    return (await fetchOnce(true)) ?? empty;
  });
  rememberPreview(canonicalAlbumUrl, request);
  void request.then(({ mediaItems }) => {
    if (mediaItems.length === 0 && previewPromiseCache.get(canonicalAlbumUrl) === request) {
      previewPromiseCache.delete(canonicalAlbumUrl);
    }
  });
  return request;
}

/** 公開アルバム内の画像・動画を本文順に返す。取得失敗時は空配列を返す。 */
export async function loadImgurAlbumMedia(albumUrl: string): Promise<MediaLink[]> {
  return (await loadImgurAlbum(albumUrl)).mediaItems;
}

/** 既存の静止画サムネイル向けに、共有したアルバム取得結果から先頭画像を返す。 */
export async function loadImgurAlbumPreviewUrl(albumUrl: string) {
  return (await loadImgurAlbum(albumUrl)).previewUrl;
}
