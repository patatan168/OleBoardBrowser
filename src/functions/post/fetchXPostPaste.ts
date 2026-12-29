/** 公開投稿と添付画像の有効性を確認し、掲示板へ貼り付ける本文を取得する。 */

import { Platform } from "react-native";
import { readResponseText } from "@/functions/common/readResponseBytes";
import {
  extractXPostPageMetadata,
  formatXPostForPaste,
  getXPostShortUrls,
  hasXPostMediaLink,
  isXPostMediaStatusUrl,
  parseXStatusUrl,
  type XOEmbedResponse,
} from "@/functions/post/xPostPaste";

const X_OEMBED_ENDPOINT = "https://publish.x.com/oembed";
const X_IMAGE_CONTENT_TYPES: Readonly<Record<string, string>> = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
  jpeg: "image/jpeg",
};

/** 抽出済み画像の拡張子を優先し、HTTP応答と形式が一致する直接URLを返す。確認できなければnullを返す。 */
async function resolveXImageUrl(value: string): Promise<string | null> {
  const url = new URL(value);
  if (url.hostname !== "pbs.twimg.com") return value;
  const extension = url.pathname.match(/\.([a-z]+)$/i)?.[1]?.toLowerCase();
  if (!extension || !X_IMAGE_CONTENT_TYPES[extension]) return null;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8_000);
  try {
    for (const format of new Set([extension, ...Object.keys(X_IMAGE_CONTENT_TYPES)])) {
      url.pathname = url.pathname.replace(/\.[a-z]+$/i, `.${format}`);
      // CDNはCORSに対応しているため、Webでも拡張子からMIMEを補うproxyを経由せず確認する。
      const response = await fetch(url.href, { credentials: "omit", method: "HEAD", signal: controller.signal });
      const contentType = response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
      if (response.status === 200 && contentType === X_IMAGE_CONTENT_TYPES[format]) return url.href;
    }
  } catch {
    // 通信失敗・時間切れでも、存在を確認できていないURLは貼り付けない。
  } finally {
    clearTimeout(timeout);
  }
  return null;
}

/** Xの展開先URLを掲示板へ貼りやすい短い形式へ揃える。 */
function normalizeExpandedXUrl(value: string) {
  try {
    const url = new URL(value);
    if (/^(?:www\.)?youtube\.com$/i.test(url.hostname)) {
      const videoId = url.pathname.match(/^\/live\/([a-z0-9_-]{6,})\/?$/i)?.[1];
      if (videoId) return `https://youtu.be/${videoId}`;
    }
  } catch {
    // 展開元のURLをそのまま使用する。
  }
  return value;
}

/** t.coをリダイレクト先まで取得せず展開し、公開HTTP(S) URLだけを返す。 */
async function expandXShortUrl(shortUrl: string): Promise<string | null> {
  const requestUrl = Platform.OS === "web" ? `/proxy?url=${encodeURIComponent(shortUrl)}` : shortUrl;
  try {
    const response = await fetch(requestUrl, {
      credentials: "omit",
      redirect: Platform.OS === "web" ? "follow" : "manual",
    });
    const location = response.headers.get(Platform.OS === "web" ? "x-ore-location" : "location");
    const resolved = location
      ? new URL(location, shortUrl)
      : Platform.OS !== "web" && response.url !== shortUrl
        ? new URL(response.url)
        : null;
    if (!resolved || !["http:", "https:"].includes(resolved.protocol) || resolved.username || resolved.password) {
      return null;
    }
    return normalizeExpandedXUrl(resolved.href);
  } catch {
    return null;
  }
}

/** X投稿ページを取得し、本文と画像・動画・GIFの直接URLを読み取る。 */
async function fetchXPostPageMetadata(canonicalUrl: string, statusId: string) {
  const requestUrl = Platform.OS === "web" ? `/proxy?url=${encodeURIComponent(canonicalUrl)}` : canonicalUrl;
  try {
    const response = await fetch(requestUrl, { credentials: "omit", headers: { Accept: "text/html" } });
    if (!response.ok) return undefined;
    return extractXPostPageMetadata(await readResponseText(response), statusId);
  } catch {
    return undefined;
  }
}

/** 公開X投稿を公式oEmbedから取得し、投稿本文へ追加できる文字列を返す。 */
export async function fetchXPostForPaste(value: string): Promise<string> {
  const status = parseXStatusUrl(value);
  if (!status) throw new Error("クリップボードにXの投稿URLがありません");

  const endpoint = new URL(X_OEMBED_ENDPOINT);
  endpoint.searchParams.set("url", status.canonicalUrl);
  endpoint.searchParams.set("omit_script", "true");
  endpoint.searchParams.set("dnt", "true");
  const requestUrl = Platform.OS === "web" ? `/proxy?url=${encodeURIComponent(endpoint.href)}` : endpoint.href;
  const response = await fetch(requestUrl, { credentials: "omit", headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error("Xの投稿を取得できませんでした");
  const body = JSON.parse(await readResponseText(response)) as Partial<XOEmbedResponse>;
  if (
    typeof body.author_name !== "string" ||
    typeof body.author_url !== "string" ||
    typeof body.html !== "string" ||
    typeof body.url !== "string"
  ) {
    throw new Error("Xの投稿情報が不正です");
  }
  const oEmbed = body as XOEmbedResponse;
  const canonicalStatus = parseXStatusUrl(oEmbed.url) ?? status;
  const shortUrls = getXPostShortUrls(oEmbed.html);
  const expandedUrls = new Map<string, string>();
  await Promise.all(
    shortUrls.map(async (shortUrl) => {
      const expandedUrl = await expandXShortUrl(shortUrl);
      if (expandedUrl) expandedUrls.set(shortUrl, expandedUrl);
    }),
  );
  const hasMediaLink = hasXPostMediaLink(oEmbed.html) || [...expandedUrls.values()].some(isXPostMediaStatusUrl);
  const pageMetadata = hasMediaLink
    ? await fetchXPostPageMetadata(canonicalStatus.canonicalUrl, canonicalStatus.statusId)
    : undefined;
  if (pageMetadata) {
    const resolvedUrls = await Promise.all(pageMetadata.mediaUrls.map(resolveXImageUrl));
    pageMetadata.mediaUrls = resolvedUrls.filter((url): url is string => url !== null);
  }
  return formatXPostForPaste(oEmbed, status, expandedUrls, pageMetadata);
}
