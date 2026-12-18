/** 許可した掲示板・メディア取得を、安全な応答形式でWebへ中継する。 */

import { getDeclaredEncoding } from "../functions/common/boardEncoding.ts";
import { BodyTooLargeError, readLimitedBody } from "../functions/common/readLimitedBody.ts";
import { isSameOriginRequest } from "../functions/common/sameOriginRequest.ts";
import { isAllowedSnsPasteFetchUrl } from "../functions/post/snsPasteUrl.ts";

const USER_AGENT = "Monazilla/1.00 (OleBoardBrowser/1.0)";
const MAX_POST_BODY_SIZE = 256 * 1024;
const MAX_COOKIE_HEADER_SIZE = 16 * 1024;
const CATBOX_MEDIA_HOSTS = new Set(["files.catbox.moe", "litter.catbox.moe"]);
const IMGUR_PAGE_HOSTS = new Set(["imgur.com", "www.imgur.com", "m.imgur.com"]);
const X_POST_HOSTS = new Set(["x.com", "www.x.com", "twitter.com", "www.twitter.com"]);
const X_STATUS_PATH_PATTERN = /^\/(?:i\/(?:web\/)?status|[a-z0-9_]{1,15}\/status)\/\d+\/?$/i;
const SHITARABA_HOSTS = new Set(["jbbs.shitaraba.net", "jbbs.livedoor.jp"]);
const MACHI_HOST_PATTERN = /(?:^|\.)machi\.to$/i;
const DONGURI_AUTH_HOST = "donguri.5ch.io";
const MEDIA_PATH_PATTERN = /\.(?:apng|avif|bmp|gif|heic|ico|jpe?g|jfif|png|webp|m4v|mov|mp4|mpeg|mpg|webm)$/i;
const BUILT_IN_BOARD_HOST_SUFFIXES = [
  "2ch.sc",
  "5ch.io",
  "5ch.net",
  "bbspink.com",
  "eddibb.cc",
  "haruhix.com",
  "jpnkn.com",
  "livedoor.jp",
  "machi.to",
  "open2ch.net",
  "punipuni.eu",
  "shitaraba.net",
] as const;
const EXTRA_BOARD_HOST_SUFFIXES = (process.env.ORE_PROXY_BOARD_HOST_SUFFIXES ?? "")
  .split(",")
  .map((value) =>
    value
      .trim()
      .toLowerCase()
      .replace(/^\.+|\.+$/g, ""),
  )
  .filter(Boolean);
const SAFE_RESPONSE_HEADERS = {
  "Content-Security-Policy": "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; sandbox",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
} as const;

type ProxyTarget = {
  contentKind: "json" | "media" | "text";
  url: URL;
};

/** ローカルネットワークやIPアドレスへの中継を拒否する。 */
function isPrivateHost(hostname: string) {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  return (
    !host.includes(".") ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.includes(":") ||
    /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)
  );
}

/** Web中継を許可する既知掲示板または運用者が明示したホストか判定する。 */
function isAllowedBoardHost(hostname: string) {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  if (host === "oimo.bbs.patatan.com") return true;
  return [...BUILT_IN_BOARD_HOST_SUFFIXES, ...EXTRA_BOARD_HOST_SUFFIXES].some(
    (suffix) => host === suffix || host.endsWith(`.${suffix}`),
  );
}

/** 上流のContent-Typeを信用せず、許可したメディア拡張子から安全なMIMEを返す。 */
function getSafeMediaContentType(url: URL) {
  const extension = url.pathname.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase();
  const contentTypes: Record<string, string> = {
    apng: "image/apng",
    avif: "image/avif",
    bmp: "image/bmp",
    gif: "image/gif",
    heic: "image/heic",
    ico: "image/x-icon",
    jpeg: "image/jpeg",
    jfif: "image/jpeg",
    jpg: "image/jpeg",
    m4v: "video/x-m4v",
    mov: "video/quicktime",
    mp4: "video/mp4",
    mpeg: "video/mpeg",
    mpg: "video/mpeg",
    png: "image/png",
    webm: "video/webm",
    webp: "image/webp",
  };
  return extension ? contentTypes[extension] : undefined;
}

/** 中継種別に応じてブラウザが実行可能文書として扱わないContent-Typeを返す。 */
function getSafeContentType(target: ProxyTarget, upstream: Headers) {
  if (target.contentKind === "json") return "application/json; charset=UTF-8";
  if (target.contentKind === "media") return getSafeMediaContentType(target.url) ?? "application/octet-stream";
  if (isAllowedSnsPasteFetchUrl(target.url)) return "text/plain; charset=UTF-8";
  const charset = getDeclaredEncoding(upstream.get("content-type"));
  return charset ? `text/plain; charset=${charset}` : "text/plain";
}

/** 固定文言のエラーにも文書実行を防ぐ共通ヘッダーを付ける。 */
function createProxyError(message: string, status: number) {
  return new Response(message, {
    status,
    headers: { ...SAFE_RESPONSE_HEADERS, "Cache-Control": "no-store", "Content-Type": "text/plain; charset=UTF-8" },
  });
}

/** X公式oEmbedへ渡す値を、公開投稿URLだけに限定する。 */
function isAllowedXEmbedUrl(url: URL) {
  if (
    url.protocol !== "https:" ||
    url.hostname.toLowerCase() !== "publish.x.com" ||
    url.port ||
    url.pathname !== "/oembed"
  ) {
    return false;
  }
  const target = url.searchParams.get("url");
  if (!target) return false;
  try {
    const statusUrl = new URL(target);
    return (
      statusUrl.protocol === "https:" &&
      !statusUrl.username &&
      !statusUrl.password &&
      !statusUrl.port &&
      X_POST_HOSTS.has(statusUrl.hostname.toLowerCase()) &&
      X_STATUS_PATH_PATTERN.test(statusUrl.pathname)
    );
  } catch {
    return false;
  }
}

/** proxy対象として許可する掲示板、メディア、アルバム、X oEmbedのURLか検証する。 */
function getTarget(request: Request, method: "GET" | "HEAD" | "POST"): ProxyTarget | null {
  const target = new URL(request.url).searchParams.get("url");
  if (!target) return null;

  try {
    const url = new URL(target);
    const isAllowedBoardPath =
      isAllowedBoardHost(url.hostname) &&
      (method === "POST"
        ? /\/test\/bbs\.cgi$/i.test(url.pathname)
        : method === "GET" &&
          (/\/(?:bbsmenu\.(?:json|html?)|head\.txt|subject\.txt|setting\.txt|[^/]+\.dat)$/i.test(url.pathname) ||
            // 掲示板名の取得用に、同じ許可ホストのトップ・ディレクトリだけを追加する。
            /^\/(?:[^/.]+\/)*$/u.test(decodeURIComponent(url.pathname))));
    const isShitarabaHost = SHITARABA_HOSTS.has(url.hostname.toLowerCase());
    const isAllowedReadCgi =
      method === "GET" &&
      /(?:^|\.)5ch\.(?:io|net)$/iu.test(url.hostname) &&
      /^\/test\/read\.cgi\/[^/]+\/\d+\/$/u.test(url.pathname) &&
      !url.search;
    const isAllowedShitarabaPath =
      isShitarabaHost &&
      (method === "GET"
        ? /^\/bbs\/(?:rawmode\.cgi\/[^/]+\/\d+\/\d+(?:\/[^/]*)?|api\/setting\.cgi\/[^/]+\/\d+\/?)$/i.test(url.pathname)
        : method === "POST" && /^\/bbs\/write\.cgi\/[^/]+\/\d+\/(?:\d+|new)\/?$/i.test(url.pathname));
    const isMachiHost = MACHI_HOST_PATTERN.test(url.hostname);
    const isAllowedMachiPath =
      isMachiHost &&
      (method === "GET"
        ? /^\/bbs\/offlaw\.cgi\/2\/[^/]+\/\d+(?:\/\d+(?:-\d*)?)?\/?$/i.test(url.pathname)
        : method === "POST" && /^\/bbs\/write\.cgi$/i.test(url.pathname));
    const isAllowedCatboxMedia =
      method !== "POST" &&
      url.protocol === "https:" &&
      CATBOX_MEDIA_HOSTS.has(url.hostname.toLowerCase()) &&
      MEDIA_PATH_PATTERN.test(url.pathname);
    const isAllowedImgurAlbum =
      method === "GET" &&
      IMGUR_PAGE_HOSTS.has(url.hostname.toLowerCase()) &&
      /^\/a\/[a-z0-9]{5,20}\/?$/i.test(url.pathname);
    const isAllowedXEmbed = method === "GET" && isAllowedXEmbedUrl(url);
    const isAllowedSnsPaste = method === "GET" && isAllowedSnsPasteFetchUrl(url);
    const isAllowedXShortLink =
      method === "GET" &&
      url.protocol === "https:" &&
      url.hostname.toLowerCase() === "t.co" &&
      !url.port &&
      /^\/[a-z0-9]+\/?$/i.test(url.pathname);
    const isAllowedXStatusPage =
      method === "GET" &&
      url.protocol === "https:" &&
      ["x.com", "www.x.com"].includes(url.hostname.toLowerCase()) &&
      !url.port &&
      X_STATUS_PATH_PATTERN.test(url.pathname);
    const isAllowedDonguriAuth =
      url.protocol === "https:" &&
      url.hostname.toLowerCase() === DONGURI_AUTH_HOST &&
      !url.port &&
      (method === "GET" ? ["/", "/logout"].includes(url.pathname) : method === "POST" && url.pathname === "/login");

    const isHttpBoard =
      url.protocol === "http:" &&
      url.hostname.replace(/\.$/u, "") !== DONGURI_AUTH_HOST &&
      (isAllowedBoardPath || isAllowedReadCgi || isAllowedShitarabaPath || isAllowedMachiPath);
    if (
      (url.protocol !== "https:" && !isHttpBoard) ||
      url.username ||
      url.password ||
      url.port ||
      isPrivateHost(url.hostname) ||
      (!isAllowedBoardPath &&
        !isAllowedReadCgi &&
        !isAllowedShitarabaPath &&
        !isAllowedMachiPath &&
        !isAllowedCatboxMedia &&
        !isAllowedImgurAlbum &&
        !isAllowedXEmbed &&
        !isAllowedXShortLink &&
        !isAllowedXStatusPage &&
        !isAllowedSnsPaste &&
        !isAllowedDonguriAuth)
    ) {
      return null;
    }

    return {
      url,
      contentKind: isAllowedCatboxMedia
        ? "media"
        : isAllowedXEmbed || (isAllowedSnsPaste && url.pathname === "/oembed")
          ? "json"
          : "text",
    };
  } catch {
    return null;
  }
}

/** 利用者が指定した同一掲示板内のURLだけを、投稿元Refererとして許可する。 */
function getPostReferer(request: Request, target: URL) {
  const value = request.headers.get("x-ore-referer");
  if (!value) return null;
  try {
    const referer = new URL(value);
    return referer.origin === target.origin ? referer.href : null;
  } catch {
    return null;
  }
}

/** メディア配信元の保存条件と経過時間を引き継ぎ、応答の共有可否を決める。 */
function setProxyCacheHeaders(headers: Headers, upstream: Response, allowMediaCache: boolean) {
  headers.set("Cache-Control", "no-store");
  if (!allowMediaCache || (upstream.status !== 200 && upstream.status !== 206)) return;
  const source = upstream.headers;
  const policy = source.get("cache-control");
  // 中継時にCookieや利用者ごとの要求ヘッダー、CDN専用の保存条件は転送しない。
  const vary = source.get("vary");
  if (
    !policy ||
    source.has("set-cookie") ||
    source.has("cdn-cache-control") ||
    source.has("surrogate-control") ||
    (vary && vary.toLowerCase() !== "accept-encoding")
  )
    return;

  headers.set("Cache-Control", policy);
  for (const name of ["age", "date", "expires", "vary"]) {
    const value = source.get(name);
    if (value) headers.set(name, value);
  }
}

/** upstream応答をブラウザへ返し、Cookieとリダイレクト先を専用ヘッダーへ移す。 */
async function forward(request: Request, method: "GET" | "HEAD" | "POST") {
  const target = getTarget(request, method);
  if (!target) return createProxyError("Invalid proxy target", 400);
  if (method === "POST" && !isSameOriginRequest(request)) {
    return createProxyError("Cross-origin posting is not allowed", 403);
  }

  const { url } = target;
  const isDonguriAuth = url.hostname === DONGURI_AUTH_HOST;
  const handlesCookies = method === "POST" || (isDonguriAuth && ["/", "/logout"].includes(url.pathname));

  const requestHeaders: HeadersInit = { "User-Agent": USER_AGENT };
  if (isAllowedSnsPasteFetchUrl(url)) requestHeaders["Accept-Language"] = "en-US,en;q=0.8";
  const cookie = handlesCookies ? request.headers.get("x-ore-cookie") : null;
  const range = request.headers.get("range");
  // 全文GETの圧縮方式と展開はサーバーのFetchへ任せる。RangeとHEADは元のバイト位置・サイズを維持する。
  if (method !== "GET" || range || request.headers.get("accept-encoding")?.trim().toLowerCase() === "identity") {
    requestHeaders["Accept-Encoding"] = "identity";
  }
  if (cookie && (cookie.length > MAX_COOKIE_HEADER_SIZE || /[\r\n]/u.test(cookie))) {
    return createProxyError("Invalid cookie header", 400);
  }
  if (cookie) requestHeaders.Cookie = cookie;
  if (isDonguriAuth) requestHeaders.Referer = `https://${DONGURI_AUTH_HOST}/`;
  if (method === "GET" && range && /^bytes=\d+-\d*$/.test(range)) requestHeaders.Range = range;
  if (method === "POST") {
    const isShitarabaPost = SHITARABA_HOSTS.has(url.hostname.toLowerCase());
    const formType = request.headers.get("content-type") ?? "";
    const formEncoding = /^application\/x-www-form-urlencoded(?:;|$)/i.test(formType)
      ? getDeclaredEncoding(formType)
      : undefined;
    const charset = isDonguriAuth ? "UTF-8" : isShitarabaPost ? "EUC-JP" : (formEncoding ?? "Shift_JIS");
    requestHeaders["Content-Type"] = `application/x-www-form-urlencoded; charset=${charset}`;
    if (isDonguriAuth) requestHeaders.Origin = `https://${DONGURI_AUTH_HOST}`;
    const match = url.pathname.match(/^\/bbs\/write\.cgi\/([^/]+)\/(\d+)\/(\d+|new)\/?$/i);
    if (!isDonguriAuth && isShitarabaPost && match) {
      const [, category, boardId, key] = match;
      requestHeaders.Referer =
        key === "new"
          ? `${url.protocol}//jbbs.shitaraba.net/bbs/writebox.cgi/${category}/${boardId}/`
          : `${url.protocol}//jbbs.shitaraba.net/bbs/read.cgi/${category}/${boardId}/${key}/`;
    } else if (!isDonguriAuth) {
      const referer = getPostReferer(request, url);
      if (referer) requestHeaders.Referer = referer;
    }
  }

  try {
    const body = method === "POST" ? await readLimitedBody(request, MAX_POST_BODY_SIZE) : undefined;

    const upstream = await fetch(url, {
      method,
      redirect: "manual",
      headers: requestHeaders,
      body,
      signal: request.signal,
    });
    const headers = new Headers(SAFE_RESPONSE_HEADERS);
    const contentEncoding = upstream.headers.get("content-encoding");
    const setCookie = upstream.headers.get("set-cookie");
    const location = upstream.headers.get("location");
    headers.set("Content-Type", getSafeContentType(target, upstream.headers));
    for (const name of ["accept-ranges", "content-range", "etag", "last-modified"]) {
      const value = upstream.headers.get(name);
      if (value) headers.set(name, value);
    }
    const contentLength = upstream.headers.get("content-length");
    if (contentLength && !contentEncoding) headers.set("content-length", contentLength);
    if (handlesCookies && setCookie) headers.set("X-Ore-Set-Cookie", setCookie);
    if (location) headers.set("X-Ore-Location", location);
    setProxyCacheHeaders(headers, upstream, method === "GET" && target.contentKind === "media");

    const hasBody = method !== "HEAD" && ![204, 205, 304].includes(upstream.status);
    return new Response(hasBody ? upstream.body : null, {
      status: upstream.status,
      headers,
    });
  } catch (error) {
    if (error instanceof BodyTooLargeError) return createProxyError("Request body too large", 413);
    return createProxyError("Upstream request failed", 502);
  }
}

/** 掲示板の公開テキストを取得する。 */
export function GET(request: Request) {
  return forward(request, "GET");
}

/** 許可済みメディアのサイズ確認を本文なしで中継する。 */
export function HEAD(request: Request) {
  return forward(request, "HEAD");
}

/** 掲示板の投稿CGIへフォーム本文を転送する。 */
export function POST(request: Request) {
  return forward(request, "POST");
}
