/** 公開投稿のHTMLから本文と添付媒体を抽出し、掲示板向けの貼り付け文へ整形する。 */
const X_STATUS_URL_PATTERN =
  /https?:\/\/(?:(?:www|mobile|m)\.)?(?:x\.com|twitter\.com)\/(?:i\/(?:web\/)?status|([a-z0-9_]{1,15})\/status)\/(\d+)/i;
const TWITTER_EPOCH_MS = 1_288_834_974_657n;
const X_POST_HOSTS = new Set([
  "x.com",
  "www.x.com",
  "mobile.x.com",
  "m.x.com",
  "twitter.com",
  "www.twitter.com",
  "mobile.twitter.com",
  "m.twitter.com",
]);
const X_IMAGE_FORMAT_PATTERN = /^(?:avif|gif|jpe?g|png|webp)$/i;

type XStatusReference = {
  canonicalUrl: string;
  handle: string | null;
  statusId: string;
};

type XVideoMedia = {
  key: string;
  kind: "video";
  quality: number;
  thumbnailUrl: string | null;
  url: string;
};

type XImageMedia = {
  key: string;
  kind: "image" | "thumbnail";
  quality: number;
  videoKey: string | null;
  url: string;
};

type XMedia = XVideoMedia | XImageMedia;

export type XOEmbedResponse = {
  author_name: string;
  author_url: string;
  html: string;
  url: string;
};

export type XPostPageMetadata = {
  description: string | null;
  mediaLines?: string[];
  mediaUrls: string[];
};

/** 文字列中のXまたは旧Twitterの投稿URLを抽出し、正規URLへ変換する。 */
export function parseXStatusUrl(value: string): XStatusReference | null {
  const match = value.match(X_STATUS_URL_PATTERN);
  if (!match) return null;
  const [, handle, statusId] = match;
  if (!statusId) return null;
  return {
    canonicalUrl: handle ? `https://x.com/${handle}/status/${statusId}` : `https://x.com/i/status/${statusId}`,
    handle: handle ?? null,
    statusId,
  };
}

/** oEmbedの投稿者URLから表示用ハンドルを取り出す。 */
function parseXAuthorHandle(value: string) {
  try {
    const url = new URL(value);
    if (!X_POST_HOSTS.has(url.hostname.toLowerCase())) return null;
    return url.pathname.match(/^\/([a-z0-9_]{1,15})\/?$/i)?.[1] ?? null;
  } catch {
    return null;
  }
}

/** oEmbedの限定的なHTML断片に含まれる文字参照をプレーンテキストへ戻す。 */
function decodeHtmlEntities(value: string) {
  const namedEntities: Record<string, string> = {
    amp: "&",
    apos: "'",
    gt: ">",
    lt: "<",
    nbsp: " ",
    quot: '"',
  };
  return value.replace(/&(#(?:x[0-9a-f]+|\d+)|[a-z]+);/gi, (entity, body: string) => {
    if (body.startsWith("#")) {
      const hexadecimal = body[1]?.toLowerCase() === "x";
      const codePoint = Number.parseInt(body.slice(hexadecimal ? 2 : 1), hexadecimal ? 16 : 10);
      if (Number.isInteger(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff) {
        return String.fromCodePoint(codePoint);
      }
      return entity;
    }
    return namedEntities[body.toLowerCase()] ?? entity;
  });
}

/** HTML開始タグの引用符付き属性を、小文字の属性名で読み取る。 */
function getHtmlAttributes(element: string) {
  const attributes = new Map<string, string>();
  for (const attribute of element.matchAll(/([:\w-]+)\s*=\s*(['"])([\s\S]*?)\2/g)) {
    attributes.set((attribute[1] ?? "").toLowerCase(), decodeHtmlEntities(attribute[3] ?? ""));
  }
  return attributes;
}

/** X投稿ページのmeta要素から、指定された属性値に対応するcontentを取り出す。 */
function getMetaContent(html: string, attributeName: string, attributeValue: string) {
  for (const match of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attributes = getHtmlAttributes(match[0] ?? "");
    if (attributes.get(attributeName.toLowerCase())?.toLowerCase() === attributeValue.toLowerCase()) {
      return attributes.get("content") ?? null;
    }
  }
  return null;
}

/** JSON内でエスケープされたX CDN URLを、URLとして検証できる形へ戻す。 */
function normalizeEmbeddedXPageHtml(html: string) {
  return html
    .replace(/\\u0026/gi, "&")
    .replace(/\\u002f/gi, "/")
    .replace(/\\u003a/gi, ":")
    .replace(/\\\//g, "/");
}

/** 対象投稿articleのうち、引用投稿としてネストされたarticleを除いたHTMLを取り出す。 */
function getXPostArticleHtml(html: string, statusId: string) {
  const articleTags = html.matchAll(/<\/?article\b[^>]*>/gi);
  const directContent: string[] = [];
  let collecting = false;
  let depth = 0;
  let contentStart = 0;

  for (const match of articleTags) {
    const element = match[0] ?? "";
    const elementStart = match.index ?? 0;
    const closing = /^<\/article\b/i.test(element);
    if (!collecting) {
      if (!closing && getHtmlAttributes(element).get("data-tweet-id") === statusId) {
        collecting = true;
        depth = 1;
        contentStart = elementStart + element.length;
      }
      continue;
    }

    if (depth === 1) directContent.push(html.slice(contentStart, elementStart));
    depth += closing ? -1 : 1;
    contentStart = elementStart + element.length;
    if (depth === 0) return directContent.join("");
  }

  if (collecting && depth === 1) directContent.push(html.slice(contentStart));
  return collecting ? directContent.join("") : null;
}

/** video.twimg.comのMP4を、同一媒体の画質比較に必要な情報付きで正規化する。 */
function normalizeXVideoUrl(value: string) {
  try {
    const url = new URL(decodeHtmlEntities(value).replace(/[),.;]+$/, ""));
    if (
      url.protocol !== "https:" ||
      url.hostname.toLowerCase() !== "video.twimg.com" ||
      url.port ||
      url.username ||
      url.password ||
      !/\.mp4$/i.test(url.pathname)
    ) {
      return null;
    }
    const family = url.pathname.match(/^\/(ext_tw_video|amplify_video)\/([^/]+)\//i);
    const tweetVideo = url.pathname.match(/^\/tweet_video\/([^/.]+)\.mp4$/i);
    const dimensions = [...url.pathname.matchAll(/\/(\d+)x(\d+)\//g)].at(-1);
    const pixels = dimensions ? Number(dimensions[1]) * Number(dimensions[2]) : 0;
    const key = family
      ? `${family[1]?.toLowerCase()}:${family[2]}`
      : tweetVideo
        ? `tweet_video:${tweetVideo[1]}`
        : `video:${url.pathname}`;
    url.search = "";
    url.hash = "";
    return {
      key,
      quality: pixels * 2 + (/\/avc1\//i.test(url.pathname) ? 1 : 0),
      url: url.href,
    };
  } catch {
    return null;
  }
}

/** pbs.twimg.comの投稿画像または動画サムネイルを原寸URLへ正規化する。 */
function normalizeXImageUrl(value: string) {
  try {
    const url = new URL(decodeHtmlEntities(value).replace(/[),.;]+$/, ""));
    if (
      url.protocol !== "https:" ||
      url.hostname.toLowerCase() !== "pbs.twimg.com" ||
      url.port ||
      url.username ||
      url.password
    ) {
      return null;
    }

    const photo = url.pathname.match(/^\/media\/([a-z0-9_-]+)(?:\.([a-z0-9]+))?(?::[a-z0-9_]+)?$/i);
    if (photo) {
      const mediaId = photo[1];
      const extension = photo[2]?.toLowerCase() ?? url.searchParams.get("format")?.toLowerCase();
      if (!mediaId || !extension || !X_IMAGE_FORMAT_PATTERN.test(extension)) return null;
      return {
        key: `photo:${mediaId}`,
        quality: photo[2] ? 1 : 0,
        url: `https://pbs.twimg.com/media/${mediaId}.${extension}`,
        videoKey: null,
      };
    }

    const videoThumbnail = url.pathname.match(
      /^\/(ext_tw_video_thumb|amplify_video_thumb)\/([^/]+)\/[\s\S]*?(?:\.([a-z0-9]+))?$/i,
    );
    const tweetVideoThumbnail = url.pathname.match(/^\/tweet_video_thumb\/([^/.]+)(?:\.([a-z0-9]+))?$/i);
    const extension =
      videoThumbnail?.[3]?.toLowerCase() ??
      tweetVideoThumbnail?.[2]?.toLowerCase() ??
      url.searchParams.get("format")?.toLowerCase();
    if (!extension || !X_IMAGE_FORMAT_PATTERN.test(extension)) return null;
    const videoKey = videoThumbnail
      ? `${videoThumbnail[1]?.replace(/_thumb$/i, "").toLowerCase()}:${videoThumbnail[2]}`
      : `tweet_video:${tweetVideoThumbnail?.[1]}`;
    return {
      key: `thumbnail:${videoKey}`,
      quality: 1,
      url: `https://pbs.twimg.com${url.pathname}${/\.[a-z0-9]+$/i.test(url.pathname) ? "" : `.${extension}`}`,
      videoKey,
    };
  } catch {
    return null;
  }
}

/** Xの構造化メディア候補を、添付順を保った動画・サムネイル・画像URLへ変換する。 */
function collectXMediaUrls(candidates: readonly { role: "content" | "thumbnail"; value: string }[]) {
  const media: XMedia[] = [];
  let lastContentVideo: XVideoMedia | null = null;
  for (const candidate of candidates) {
    const video = candidate.role === "content" ? normalizeXVideoUrl(candidate.value) : null;
    if (video) {
      const previous = media.find((item): item is XVideoMedia => item.kind === "video" && item.key === video.key);
      if (previous) {
        if (video.quality > previous.quality) {
          previous.quality = video.quality;
          previous.url = video.url;
        }
        lastContentVideo = previous;
      } else {
        const nextVideo: XVideoMedia = { ...video, kind: "video", thumbnailUrl: null };
        media.push(nextVideo);
        lastContentVideo = nextVideo;
      }
      continue;
    }

    const image = normalizeXImageUrl(candidate.value);
    if (!image) {
      if (candidate.role === "content") lastContentVideo = null;
      continue;
    }
    if (candidate.role === "thumbnail") {
      const matchingVideo = image.videoKey
        ? media.find((item): item is XVideoMedia => item.kind === "video" && item.key === image.videoKey)
        : lastContentVideo;
      if (matchingVideo) {
        matchingVideo.thumbnailUrl ??= image.url;
        continue;
      }
    }
    if (candidate.role === "content") lastContentVideo = null;
    const previousImage = media.find((item): item is XImageMedia => item.kind !== "video" && item.key === image.key);
    if (previousImage) {
      if (candidate.role === "content" && image.quality > previousImage.quality) {
        previousImage.quality = image.quality;
        previousImage.url = image.url;
      }
      continue;
    }
    if (media.some((item) => item.url === image.url)) continue;
    media.push({ ...image, kind: candidate.role === "thumbnail" ? "thumbnail" : "image" });
  }

  for (let index = media.length - 1; index >= 0; index -= 1) {
    const item = media[index];
    if (item?.kind !== "thumbnail" || !item.videoKey) continue;
    const matchingVideo = media.find(
      (candidate): candidate is XVideoMedia => candidate.kind === "video" && candidate.key === item.videoKey,
    );
    if (!matchingVideo) continue;
    matchingVideo.thumbnailUrl ??= item.url;
    media.splice(index, 1);
  }

  const mediaLines: string[] = [];
  const mediaUrls: string[] = [];
  const seen = new Set<string>();
  for (const item of media) {
    const itemUrls: string[] = [];
    for (const url of item.kind === "video" ? [item.url, item.thumbnailUrl] : [item.url]) {
      if (!url || seen.has(url)) continue;
      seen.add(url);
      mediaUrls.push(url);
      itemUrls.push(url);
    }
    mediaLines.push(...itemUrls);
  }
  return { mediaLines, mediaUrls };
}

/** Schema.orgのcontentUrlとthumbnailUrlを、X投稿の添付メディア候補として読む。 */
function getStructuredXMediaCandidates(html: string) {
  const candidates: { role: "content" | "thumbnail"; value: string }[] = [];
  for (const match of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attributes = getHtmlAttributes(match[0] ?? "");
    const itemProperty = attributes.get("itemprop")?.toLowerCase();
    const content = attributes.get("content");
    if (!content || (itemProperty !== "contenturl" && itemProperty !== "thumbnailurl")) continue;
    candidates.push({ role: itemProperty === "thumbnailurl" ? "thumbnail" : "content", value: content });
  }
  return candidates;
}

/** 旧形式HTMLやシリアライズ済みJSONに残るX CDN URLをフォールバック候補として読む。 */
function getEmbeddedXMediaCandidates(html: string) {
  const normalizedHtml = normalizeEmbeddedXPageHtml(html);
  const candidates: { role: "content" | "thumbnail"; value: string }[] = [];
  for (const match of normalizedHtml.matchAll(/https:\/\/(?:video|pbs)\.twimg\.com\/[^\s'"<>\\]+/gi)) {
    const value = match[0];
    if (!value) continue;
    candidates.push({ role: /\/[^/?]*video_thumb\//i.test(value) ? "thumbnail" : "content", value });
  }
  return candidates;
}

/** 対象articleがない旧X HTMLでは、ページheadのOG画像だけを安全な静止画候補として読む。 */
function getXOpenGraphImageCandidates(html: string) {
  const candidates: { role: "content"; value: string }[] = [];
  for (const match of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attributes = getHtmlAttributes(match[0] ?? "");
    const property = attributes.get("property")?.toLowerCase();
    const content = attributes.get("content");
    if (!content || (property !== "og:image" && property !== "og:image:url" && property !== "og:image:secure_url")) {
      continue;
    }
    candidates.push({ role: "content", value: content });
  }
  return candidates;
}

/** 新形式ページの写真リンク内から、対象投稿に属する画像だけを取り出す。 */
function getXPhotoLinkCandidates(html: string, statusId: string) {
  const candidates: { role: "content"; value: string }[] = [];
  for (const match of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const href = getHtmlAttributes(match[1] ?? "").get("href");
    if (!href) continue;
    let url: URL;
    try {
      url = new URL(href, "https://x.com");
    } catch {
      continue;
    }
    if (
      !isXPostMediaStatusUrl(url.href) ||
      parseXStatusUrl(url.href)?.statusId !== statusId ||
      !/\/photo\/\d+\/?$/i.test(url.pathname)
    )
      continue;
    for (const image of (match[2] ?? "").matchAll(/<img\b[^>]*>/gi)) {
      const src = getHtmlAttributes(image[0]).get("src");
      if (src && normalizeXImageUrl(src)?.videoKey === null) candidates.push({ role: "content", value: src });
    }
  }
  return candidates;
}

/** X投稿ページに埋め込まれた本文と、画像・動画・GIFの直接URLを読み取る。 */
export function extractXPostPageMetadata(html: string, statusId?: string): XPostPageMetadata {
  const pageStatusId = statusId ?? parseXStatusUrl(getMetaContent(html, "property", "og:url") ?? "")?.statusId;
  const articleHtml = pageStatusId ? getXPostArticleHtml(html, pageStatusId) : null;
  const structuredCandidates = articleHtml ? getStructuredXMediaCandidates(articleHtml) : [];
  const photoCandidates = pageStatusId ? getXPhotoLinkCandidates(html, pageStatusId) : [];
  const media = collectXMediaUrls(
    structuredCandidates.length > 0
      ? structuredCandidates
      : photoCandidates.length > 0
        ? photoCandidates
        : pageStatusId
          ? getXOpenGraphImageCandidates(html)
          : getEmbeddedXMediaCandidates(articleHtml ?? html),
  );
  const articleBody = articleHtml ? getMetaContent(articleHtml, "itemprop", "articleBody") : null;
  return {
    description: getMetaContent(html, "property", "og:description")?.trim() ?? articleBody?.trim() ?? null,
    ...(media.mediaLines.length < media.mediaUrls.length ? { mediaLines: media.mediaLines } : {}),
    mediaUrls: media.mediaUrls,
  };
}

/** oEmbed本文にpic.twitter.comまたはpic.x.com形式のメディアリンクが含まれるか判定する。 */
export function hasXPostMediaLink(html: string) {
  return getXPostMediaShortUrls(html).length > 0;
}

/** oEmbed本文から、X添付メディアを示すt.co短縮URLを取り出す。 */
function getXPostMediaShortUrls(html: string) {
  const urls = new Set<string>();
  for (const match of html.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi)) {
    const attributes = getHtmlAttributes(match[0] ?? "");
    const label = decodeHtmlEntities((match[1] ?? "").replace(/<[^>]+>/g, "")).trim();
    if (!/^pic\.(?:twitter|x)\.com\//i.test(label)) continue;
    const shortUrl = normalizeXShortUrl(attributes.get("href") ?? "");
    if (shortUrl) urls.add(shortUrl);
  }
  return [...urls];
}

/** t.coのHTTP(S) URLを、プロキシで許可するHTTPS形式へ正規化する。 */
function normalizeXShortUrl(value: string) {
  try {
    const url = new URL(value);
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.hostname.toLowerCase() !== "t.co" ||
      url.port ||
      url.username ||
      url.password ||
      !/^\/[a-z0-9]+\/?$/i.test(url.pathname)
    ) {
      return null;
    }
    url.protocol = "https:";
    return url.href;
  } catch {
    return null;
  }
}

/** 展開済みURLがX投稿に添付された写真または動画の個別表示URLか判定する。 */
export function isXPostMediaStatusUrl(value: string) {
  try {
    const url = new URL(value);
    return (
      ["http:", "https:"].includes(url.protocol) &&
      X_POST_HOSTS.has(url.hostname.toLowerCase()) &&
      !url.port &&
      !url.username &&
      !url.password &&
      /^\/(?:i\/(?:web\/)?status|[a-z0-9_]{1,15}\/status)\/\d+\/(?:photo|video)\/\d+\/?$/i.test(url.pathname)
    );
  } catch {
    return false;
  }
}

/** 引用先候補として、写真・動画の個別表示を除く投稿URLか厳密に判定する。 */
function isXPostQuoteUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      ["http:", "https:"].includes(url.protocol) &&
      X_POST_HOSTS.has(url.hostname.toLowerCase()) &&
      !url.port &&
      !url.username &&
      !url.password &&
      /^\/(?:i\/(?:web\/)?status|[a-z0-9_]{1,15}\/status)\/\d+\/?$/i.test(url.pathname)
    );
  } catch {
    return false;
  }
}

/** oEmbed本文のアンカーを表示文字または展開済みURLへ置き換える。 */
function replaceXPostAnchors(html: string, expandedUrls: ReadonlyMap<string, string>) {
  return html.replace(
    /<a\b[^>]*href=(['"])(.*?)\1[^>]*>([\s\S]*?)<\/a>/gi,
    (_anchor, _quote: string, encodedHref: string, label: string) => {
      const href = decodeHtmlEntities(encodedHref);
      const shortUrl = normalizeXShortUrl(href);
      return expandedUrls.get(shortUrl ?? href) ?? (isXPostQuoteUrl(href) ? href : label.replace(/<[^>]+>/g, ""));
    },
  );
}

/** XのoEmbed本文に含まれるt.co短縮URLを重複なしで返す。 */
export function getXPostShortUrls(html: string): string[] {
  const urls = new Set<string>();
  for (const match of html.matchAll(/<a\b[^>]*href=(['"])(.*?)\1[^>]*>/gi)) {
    const href = decodeHtmlEntities(match[2] ?? "");
    const shortUrl = normalizeXShortUrl(href);
    if (shortUrl) urls.add(shortUrl);
  }
  return [...urls];
}

/** X公式oEmbedのblockquoteから投稿本文だけを改行付きで取り出す。 */
export function extractXPostText(html: string, expandedUrls: ReadonlyMap<string, string> = new Map()): string {
  const paragraph = html.match(/<p\b[^>]*>([\s\S]*?)<\/p>/i)?.[1];
  if (!paragraph) throw new Error("Xの投稿本文を読み取れませんでした");
  return decodeHtmlEntities(
    replaceXPostAnchors(paragraph, expandedUrls)
      .replace(/<br\s*\/?\s*>/gi, "\n")
      .replace(/<[^>]+>/g, "")
      .trim(),
  );
}

/** プレーンテキスト本文中のt.co URLを取得済みの元URLへ置き換える。 */
function expandXPostTextUrls(text: string, expandedUrls: ReadonlyMap<string, string>) {
  let expanded = text;
  for (const [shortUrl, originalUrl] of expandedUrls) {
    expanded = expanded.split(shortUrl).join(originalUrl);
    expanded = expanded.split(shortUrl.replace(/^https:/i, "http:")).join(originalUrl);
  }
  return expanded.trim();
}

/** XのSnowflake投稿IDを、日本時間の掲示板向け日時表記へ変換する。 */
export function formatXStatusDate(statusId: string): string {
  let timestamp: number;
  try {
    timestamp = Number((BigInt(statusId) >> 22n) + TWITTER_EPOCH_MS);
  } catch {
    throw new Error("Xの投稿日時を読み取れませんでした");
  }
  if (!Number.isFinite(timestamp)) throw new Error("Xの投稿日時を読み取れませんでした");

  const japanDate = new Date(timestamp + 9 * 60 * 60 * 1_000);
  if (Number.isNaN(japanDate.getTime())) throw new Error("Xの投稿日時を読み取れませんでした");
  const pad = (number: number) => String(number).padStart(2, "0");
  return `${japanDate.getUTCFullYear()}/${pad(japanDate.getUTCMonth() + 1)}/${pad(japanDate.getUTCDate())} ${pad(japanDate.getUTCHours())}:${pad(japanDate.getUTCMinutes())}:${pad(japanDate.getUTCSeconds())}`;
}

/** 本文末尾の引用先投稿URLを省く。文中のリンクや未展開の短縮URLは保持する。 */
function omitXPostQuoteUrl(text: string): string {
  return text.replace(/(?:^|\s+)https?:\/\/\S+$/i, (suffix) => (isXPostQuoteUrl(suffix.trim()) ? "" : suffix)).trim();
}

/** X公式oEmbed応答を、末尾の引用先URLを省いた名前・ID・日時・本文・元投稿URLへ整形する。 */
export function formatXPostForPaste(
  response: XOEmbedResponse,
  fallback: XStatusReference,
  expandedUrls: ReadonlyMap<string, string> = new Map(),
  pageMetadata?: XPostPageMetadata,
): string {
  const canonical = parseXStatusUrl(response.url) ?? fallback;
  const handle = parseXAuthorHandle(response.author_url) ?? canonical.handle;
  if (!handle) throw new Error("Xの投稿者IDを読み取れませんでした");
  const directMediaUrls = pageMetadata?.mediaUrls ?? [];
  const directMediaLines = directMediaUrls;
  const bodyExpandedUrls = new Map(expandedUrls);
  if (directMediaUrls.length > 0) {
    for (const mediaShortUrl of getXPostMediaShortUrls(response.html)) bodyExpandedUrls.set(mediaShortUrl, "");
    for (const [shortUrl, expandedUrl] of expandedUrls) {
      if (isXPostMediaStatusUrl(expandedUrl)) bodyExpandedUrls.set(shortUrl, "");
    }
  }
  const text = pageMetadata?.description
    ? expandXPostTextUrls(pageMetadata.description, bodyExpandedUrls)
    : extractXPostText(response.html, bodyExpandedUrls);
  const body = [omitXPostQuoteUrl(text), ...directMediaLines].filter(Boolean).join("\n");
  return `${response.author_name} @${handle} (${formatXStatusDate(canonical.statusId)})\n${body}\n${canonical.canonicalUrl}`;
}
