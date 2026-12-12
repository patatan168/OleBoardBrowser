/** SNS貼付の共有URLを正規化し、Web中継にも同じ取得先制限を適用する。 */
export type SnsPasteTarget = {
  service: "x" | "instagram" | "youtube" | "niconico" | "twitch" | "tiktok";
  kind: "social" | "video";
  canonicalUrl: string;
  pasteUrl: string;
  shortLink?: boolean;
};

/** 認証情報や標準外ポートを含まないHTTPS URLだけを読み取る。 */
function readPublicUrl(value: string): URL | null {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !url.port ? url : null;
  } catch {
    return null;
  }
}

/** サービス固有のURLを正規取得先と貼り付け用URLへ分ける。 */
function createTarget(
  service: SnsPasteTarget["service"],
  canonicalUrl: string,
  pasteUrl = canonicalUrl,
): SnsPasteTarget {
  return { service, kind: service === "x" || service === "instagram" ? "social" : "video", canonicalUrl, pasteUrl };
}

/** YouTubeのwatch・live・shorts・短縮URLを同じ動画IDに揃える。 */
function parseYouTubeUrl(url: URL): SnsPasteTarget | null {
  const id =
    url.hostname === "youtu.be"
      ? url.pathname.slice(1)
      : url.pathname === "/watch"
        ? url.searchParams.get("v")
        : url.pathname.match(/^\/(?:live|shorts|embed)\/([\w-]+)\/?$/)?.[1];
  return id && /^[\w-]{11}$/.test(id)
    ? createTarget("youtube", `https://www.youtube.com/watch?v=${id}`, `https://youtu.be/${id}`)
    : null;
}

/** Twitchの配信・録画・クリップだけを取り出し、プロフィール内の別タブを除外する。 */
function parseTwitchUrl(url: URL): SnsPasteTarget | null {
  const clip =
    url.hostname === "clips.twitch.tv"
      ? url.pathname.match(/^\/([\w-]+)\/?$/)?.[1]
      : url.pathname.match(/^\/[\w]+\/clip\/([\w-]+)\/?$/)?.[1];
  if (clip && clip !== "embed") {
    const pasteUrl = `https://clips.twitch.tv/${clip}`;
    return createTarget(
      "twitch",
      url.hostname === "clips.twitch.tv" ? pasteUrl : `https://www.twitch.tv${url.pathname.replace(/\/$/, "")}`,
      pasteUrl,
    );
  }
  if (url.hostname === "clips.twitch.tv") return null;
  const video = url.pathname.match(/^\/videos\/(\d+)\/?$/)?.[1];
  if (video) return createTarget("twitch", `https://www.twitch.tv/videos/${video}`);
  const channel = url.pathname.match(/^\/([a-z0-9_]{1,25})\/?$/i)?.[1];
  if (
    !channel ||
    /^(?:directory|downloads|jobs|login|logout|settings|signup|subscriptions|wallet|inventory)$/i.test(channel)
  )
    return null;
  return createTarget("twitch", `https://www.twitch.tv/${channel}`);
}

/** 許可したサービスの投稿ページだけを解析する。短縮URLの転送先も再度この判定を通す。 */
function parseXUrl(url: URL): SnsPasteTarget | null {
  const match = url.pathname.match(
    /^\/(i\/(?:web\/)?status|[a-z0-9_]{1,15}\/status)\/(\d+)(?:\/(?:photo|video)\/\d+)?\/?$/i,
  );
  return match
    ? createTarget("x", `https://x.com/${match[1]?.startsWith("i/") ? "i/status" : match[1]}/${match[2]}`)
    : null;
}

/** Instagramの投稿・リールだけを認め、プロフィールを除外する。 */
function parseInstagramUrl(url: URL): SnsPasteTarget | null {
  const path = url.pathname.match(/^\/(p|reel|tv)\/([\w-]+)\/?$/);
  return path ? createTarget("instagram", `https://www.instagram.com/${path[1]}/${path[2]}/`) : null;
}

/** ニコニコの動画と生放送をIDで区別する。 */
function parseNicoUrl(url: URL): SnsPasteTarget | null {
  const id = url.pathname.match(
    url.hostname === "nico.ms" ? /^\/((?:sm|so|nm|lv)\d+|\d+)\/?$/ : /^\/watch\/((?:sm|so|nm|lv)\d+|\d+)\/?$/,
  )?.[1];
  if (!id) return null;
  const pageHost = id.startsWith("lv") ? "live.nicovideo.jp" : "www.nicovideo.jp";
  return createTarget("niconico", `https://${pageHost}/watch/${id}`, `https://nico.ms/${id}`);
}

/** TikTokの動画URLと共有用短縮URLを区別する。 */
function parseTikTokUrl(url: URL): SnsPasteTarget | null {
  if (/^\/@[\w.-]+\/video\/\d+\/?$/.test(url.pathname))
    return createTarget("tiktok", `https://www.tiktok.com${url.pathname.replace(/\/$/, "")}`);
  if (
    (["vm.tiktok.com", "vt.tiktok.com"].includes(url.hostname) && /^\/[a-z0-9]+\/?$/i.test(url.pathname)) ||
    /^\/t\/[a-z0-9]+\/?$/i.test(url.pathname)
  ) {
    const canonicalUrl = `${url.origin}${url.pathname}`;
    return { ...createTarget("tiktok", canonicalUrl), shortLink: true };
  }
  return null;
}

const SERVICE_PARSERS: readonly { hosts: readonly string[]; parse: (url: URL) => SnsPasteTarget | null }[] = [
  { hosts: ["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"], parse: parseYouTubeUrl },
  {
    hosts: [
      "x.com",
      "www.x.com",
      "twitter.com",
      "www.twitter.com",
      "mobile.x.com",
      "mobile.twitter.com",
      "m.x.com",
      "m.twitter.com",
    ],
    parse: parseXUrl,
  },
  { hosts: ["instagram.com", "www.instagram.com"], parse: parseInstagramUrl },
  { hosts: ["nico.ms", "www.nicovideo.jp", "nicovideo.jp", "live.nicovideo.jp"], parse: parseNicoUrl },
  { hosts: ["twitch.tv", "www.twitch.tv", "m.twitch.tv", "clips.twitch.tv"], parse: parseTwitchUrl },
  { hosts: ["tiktok.com", "www.tiktok.com", "m.tiktok.com", "vm.tiktok.com", "vt.tiktok.com"], parse: parseTikTokUrl },
];

/** 許可したホストに対応するパーサーで、投稿URLだけを読み取る。 */
function parseTargetUrl(url: URL): SnsPasteTarget | null {
  return SERVICE_PARSERS.find((service) => service.hosts.includes(url.hostname.toLowerCase()))?.parse(url) ?? null;
}

/** 共有文に含まれる最初の対応URLを返す。対応外・認証付きURLはnullを返す。 */
export function parseSnsPasteUrl(value: string): SnsPasteTarget | null {
  for (const match of value.matchAll(/https?:\/\/[^\s<>"'`]+/gi)) {
    const url = readPublicUrl(match[0].replace(/[。）、),.!]+$/, ""));
    const target = url ? parseTargetUrl(url) : null;
    if (target) return target;
  }
  return null;
}

/** Web中継で、固定の公式oEmbedか対応投稿ページだけをGET可能にする。 */
export function isAllowedSnsPasteFetchUrl(url: URL): boolean {
  if (!readPublicUrl(url.href)) return false;
  if (url.pathname === "/oembed" && ["www.youtube.com", "www.tiktok.com"].includes(url.hostname)) {
    const embedded = readPublicUrl(url.searchParams.get("url") ?? "");
    const target = embedded ? parseTargetUrl(embedded) : null;
    return Boolean(
      target &&
        !target.shortLink &&
        (url.hostname === "www.youtube.com" ? target.service === "youtube" : target.service === "tiktok"),
    );
  }
  const target = parseTargetUrl(url);
  return Boolean(
    target &&
      target.service !== "x" &&
      (url.search === "" || (target.service === "youtube" && /^\?v=[\w-]{11}$/.test(url.search))),
  );
}

const SHARING_QUERY_RULES = [
  { hosts: ["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"], keys: ["si", "feature"] },
  { hosts: ["instagram.com", "www.instagram.com"], keys: ["igsh", "igshid", "ig_rid"] },
  { hosts: ["x.com", "www.x.com", "twitter.com", "www.twitter.com", "mobile.twitter.com"], keys: ["s", "t"] },
  {
    hosts: ["tiktok.com", "www.tiktok.com", "vm.tiktok.com", "vt.tiktok.com"],
    keys: ["_r", "_t", "is_from_webapp", "sender_device", "share_app_id", "share_item_id", "share_link_id"],
  },
];

const IMAGE_CDN_QUERY_RULES = [
  {
    host: /(?:^|\.)cdninstagram\.com$/i,
    path: /^\/v\//,
    keys: ["_nc_cat", "ccb", "_nc_sid", "efg", "_nc_zt"],
  },
  {
    host: /(?:^|\.)tiktokcdn\.com$/i,
    path: /^\/tos-[^/]+\//,
    keys: ["dr", "t", "ps", "shp", "shcp", "idc"],
  },
];

/** 共有・追跡用と画像CDNの検証済みの不要キーを判定し、未知のキーは保持する。 */
function isUnnecessaryQuery(key: string, url: URL): boolean {
  const hostname = url.hostname.toLowerCase();
  return (
    /^(?:utm_.+|fbclid|gclid|dclid|msclkid|yclid|twclid|ttclid|igshid)$/i.test(key) ||
    SHARING_QUERY_RULES.some((rule) => rule.hosts.includes(hostname) && rule.keys.includes(key.toLowerCase())) ||
    IMAGE_CDN_QUERY_RULES.some(
      (rule) => rule.host.test(hostname) && rule.path.test(url.pathname) && rule.keys.includes(key.toLowerCase()),
    )
  );
}

/** 動画IDと画像パスだけで取得できるYouTubeの静止サムネイルか判定する。 */
function isStaticYouTubeThumbnail(url: URL): boolean {
  return (
    /^(?:i[0-4]?\.ytimg\.com|img\.youtube\.com)$/i.test(url.hostname) &&
    /^\/vi(?:_webp)?\/[\w-]{11}\/[\w-]+\.(?:jpe?g|webp)$/i.test(url.pathname)
  );
}

/** URL内の不要クエリだけを除く。残すクエリは署名を壊さないよう再エンコードしない。 */
function cleanPasteUrl(value: string): string {
  try {
    const url = new URL(value);
    const hashIndex = value.indexOf("#");
    const end = hashIndex < 0 ? value.length : hashIndex;
    const queryIndex = value.indexOf("?");
    if (queryIndex < 0 || queryIndex >= end) return value;
    if (isStaticYouTubeThumbnail(url)) return value.slice(0, queryIndex) + value.slice(end);
    const query = value.slice(queryIndex + 1, end);
    const kept = query
      .split("&")
      .filter((part) => {
        const key = new URLSearchParams(part).keys().next().value ?? "";
        return !isUnnecessaryQuery(key, url);
      })
      .join("&");
    if (kept === query) return value;
    return `${value.slice(0, queryIndex)}${kept ? `?${kept}` : ""}${value.slice(end)}`;
  } catch {
    return value;
  }
}

/**
 * SNS貼付結果から共有・追跡用と画像CDNの不要クエリを除く。
 * @param value 取得と整形が完了した貼付文字列。
 * @returns 本文、句読点、必要なクエリとフラグメントを保持した文字列。
 */
export function cleanSnsPasteText(value: string): string {
  return value.replace(/https?:\/\/[^\s<>"'`]+/gi, (match) => {
    const url = match.replace(/[。、「」『』（））、),.!]+$/, "");
    return cleanPasteUrl(url) + match.slice(url.length);
  });
}
