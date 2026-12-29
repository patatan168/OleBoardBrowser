/** 本文リンクを分類し、正規スレッドURLとレスの移動先を分離して保持する。 */
import { getBbsThreadLocation } from "@/functions/board/bbsThreadLocation";
import { getEddistThreadLocation, getEddistThreadUrl } from "@/functions/board/eddist";
import { getMachiBoardLocation, getMachiThreadUrl } from "@/functions/board/machi";
import { classifyParsedMediaUrlType, type MediaLink, mayBeMediaUrl } from "@/functions/media/mediaUrl";
import { normalizeIncompleteHttpUrl, splitHttpUrlSuffix } from "@/functions/url/httpUrl";

export type ResponseUrlKind = "x" | "youtube" | "media" | "board" | "other";
const SOCIAL_URL_KINDS_BY_HOST = new Map<string, "x" | "youtube">([
  ["x.com", "x"],
  ["mobile.x.com", "x"],
  ["twitter.com", "x"],
  ["mobile.twitter.com", "x"],
  ["youtu.be", "youtube"],
  ["youtube.com", "youtube"],
  ["m.youtube.com", "youtube"],
]);
const HTTP_AUTHORITY_END_SOURCE = String.raw`(?=(?::\d*)?(?:[/?#]|$))`;
const SIMPLE_HTTP_AUTHORITY_SOURCE = `[a-z0-9.-]+${HTTP_AUTHORITY_END_SOURCE}`;
const SIMPLE_HTTP_AUTHORITY_PATTERN = new RegExp(SIMPLE_HTTP_AUTHORITY_SOURCE, "iy");
const SOCIAL_HOSTS = Array.from(SOCIAL_URL_KINDS_BY_HOST.keys());
const SOCIAL_HOST_SOURCE = SOCIAL_HOSTS.map((host) => host.replaceAll(".", "\\.")).join("|");
// ポートや認証情報が付くURLは、本文と同じURLパーサーへ渡す。
const DIRECT_SOCIAL_URL = new RegExp(String.raw`^h?ttps?:\/\/(?:www\.)?(${SOCIAL_HOST_SOURCE})(?=[/?#]|$)`, "i");
const SIMPLE_NON_SOCIAL_HTTP_HOST_PATTERN = new RegExp(
  String.raw`^h?ttps?:\/\/(?!(?:www\.)?(?:${SOCIAL_HOST_SOURCE})${HTTP_AUTHORITY_END_SOURCE})${SIMPLE_HTTP_AUTHORITY_SOURCE}`,
  "i",
);

export type BulletinBoardDestination =
  | { type: "board"; boardUrl: string }
  | { type: "thread"; boardUrl: string; threadUrl: string; threadKey: string; initialResponseNumber?: number };

type ResponseUrlClassification = {
  kind: ResponseUrlKind;
  boardDestination: BulletinBoardDestination | null;
  mediaType?: MediaLink["type"];
};

/** 本文の表示文字列と、必要なら先頭のhを補った遷移先を保持するURL情報。 */
export type ResponseUrl = ResponseUrlClassification & {
  /** 本文どおりの表示・コピー用URL。 */
  url: string;
  /** タップ遷移に使う有効なHTTP(S) URL。 */
  targetUrl: string;
  suffix: string;
};

/** 比較用に板URLのクエリと末尾スラッシュを正規化する。 */
function normalizeBoardUrl(rawUrl: string) {
  try {
    const url = new URL(rawUrl);
    return clearBoardUrlSuffix(url).replace(/^http:/u, "https:");
  } catch {
    return null;
  }
}

/** 板URLの比較からクエリとフラグメントを除き、末尾スラッシュをそろえる。 */
function clearBoardUrlSuffix(url: URL) {
  url.hash = "";
  url.search = "";
  if (!url.pathname.endsWith("/")) url.pathname += "/";
  return url.toString();
}

/**
 * レスごとの判定で再利用する、正規化済み板URLの集合を作る。
 * @param boardUrls 掲示板メニューで判明している板URL。
 * @returns 不正なURLを除外した比較用URL集合。
 */
export function createKnownBoardUrlSet(boardUrls: readonly string[]) {
  return new Set(boardUrls.map(normalizeBoardUrl).filter((url): url is string => url !== null));
}

/** 直近1件のURL列の写しだけを保持し、呼び出し元の配列変更も検出する。 */
let knownBoardUrlSetCache: Readonly<{ boardUrls: readonly string[]; urls: ReadonlySet<string> }> | null = null;

/**
 * 同じ内容の板一覧から作った正規化結果を、スレッドの再マウント後も再利用する。
 * @param boardUrls 板の追加・削除・URL変更を照合する一覧。
 * @returns 共有する読み取り専用集合。異なる一覧が届いたら直近の結果を置き換える。
 */
export function getOrCreateKnownBoardUrlSet(boardUrls: readonly string[]): ReadonlySet<string> {
  const cached = knownBoardUrlSetCache;
  if (
    cached &&
    cached.boardUrls.length === boardUrls.length &&
    cached.boardUrls.every((url, index) => url === boardUrls[index])
  )
    return cached.urls;
  const created = createKnownBoardUrlSet(boardUrls);
  knownBoardUrlSetCache = { boardUrls: [...boardUrls], urls: created };
  return created;
}

/** 掲示板URLからアプリ内で開く板またはスレッドの遷移先を取得する。 */
function getBulletinBoardLocation(url: URL, knownBoardUrls?: ReadonlySet<string>) {
  if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password) return null;
  const path = url.pathname;
  const eddistThreadLocation = getEddistThreadLocation(url);
  if (eddistThreadLocation) {
    return {
      type: "thread" as const,
      boardUrl: eddistThreadLocation.boardUrl,
      threadUrl: getEddistThreadUrl(eddistThreadLocation, eddistThreadLocation.threadKey),
      threadKey: eddistThreadLocation.threadKey,
    };
  }
  const machiLocation = getMachiBoardLocation(url);
  if (machiLocation?.threadKey) {
    return {
      type: "thread" as const,
      boardUrl: machiLocation.boardUrl,
      threadUrl: getMachiThreadUrl(machiLocation, machiLocation.threadKey),
      threadKey: machiLocation.threadKey,
    };
  }
  const shitarabaThreadMatch = path.match(/^\/bbs\/(?:read|rawmode)\.cgi\/([^/]+)\/(\d+)\/(\d+)(?:\/.*)?$/u);
  if (["jbbs.shitaraba.net", "jbbs.livedoor.jp"].includes(url.hostname.toLowerCase()) && shitarabaThreadMatch) {
    const [, category, boardId, threadKey] = shitarabaThreadMatch;
    return {
      type: "thread" as const,
      boardUrl: `${url.protocol}//jbbs.shitaraba.net/${category}/${boardId}/`,
      threadUrl: `${url.protocol}//jbbs.shitaraba.net/bbs/read.cgi/${category}/${boardId}/${threadKey}/`,
      threadKey,
    };
  }
  const thread = getBbsThreadLocation(url);
  if (thread) return { type: "thread" as const, ...thread };

  if (!knownBoardUrls?.size) return null;
  const normalizedUrl = clearBoardUrlSuffix(url);
  if (knownBoardUrls.has(normalizedUrl.replace(/^http:/u, "https:"))) {
    return { type: "board" as const, boardUrl: normalizedUrl };
  }
  return null;
}

/** 単一レス・範囲の先頭・レス用フラグメントを、正の安全な整数だけへ変換する。 */
function getLinkedResponseNumber(url: URL, threadKey: string) {
  const pathSelector = url.pathname.match(new RegExp(`/${threadKey}/([^/]+)/?$`, "u"))?.[1];
  const pathNumber = pathSelector?.match(/^(\d+)(?:n|-\d*|(?:,\d+)+)?$/u)?.[1];
  const fragmentNumber = url.hash.match(/^#(?:res|r)?(\d+)$/iu)?.[1];
  const number = Number(pathNumber ?? fragmentNumber);
  return Number.isSafeInteger(number) && number > 0 ? number : undefined;
}

/** スレッドの識別URLからレス指定を分離し、キャッシュと遷移先の両方を保つ。 */
function getBulletinBoardDestination(url: URL, knownBoardUrls: ReadonlySet<string>): BulletinBoardDestination | null {
  const destination = getBulletinBoardLocation(url, knownBoardUrls);
  if (destination?.type !== "thread") return destination;
  const initialResponseNumber = getLinkedResponseNumber(url, destination.threadKey);
  return initialResponseNumber === undefined ? destination : { ...destination, initialResponseNumber };
}

/**
 * スレッドURLをDAT取得用ではない通常の閲覧URLへ変換する。
 * @param rawUrl read.cgi、DAT、または掲示板固有形式のスレッドURL。
 * @returns 認識できる場合は正規化した閲覧URL、それ以外は入力値。
 */
export function getThreadViewUrl(rawUrl: string) {
  try {
    const targetUrl = normalizeIncompleteHttpUrl(rawUrl);
    const destination = getBulletinBoardLocation(new URL(targetUrl));
    return destination?.type === "thread" ? destination.threadUrl : rawUrl;
  } catch {
    return rawUrl;
  }
}

/**
 * スレッドURLから指定レスを直接開く閲覧URLを作る。
 * @param rawThreadUrl read.cgi、DAT、または掲示板固有形式のスレッドURL。
 * @param responseNumber URLへ付加するレス番号。
 * @returns クエリとフラグメントを除き、レス番号を末尾へ付けた閲覧URL。
 */
export function getResponseViewUrl(rawThreadUrl: string, responseNumber: number) {
  const threadUrl = getThreadViewUrl(rawThreadUrl);
  if (!Number.isSafeInteger(responseNumber) || responseNumber < 1) return threadUrl;

  try {
    const url = new URL(threadUrl);
    url.hash = "";
    url.search = "";
    url.pathname = `${url.pathname.replace(/\/+$/u, "")}/${responseNumber}`;
    return url.toString();
  } catch {
    return `${threadUrl.replace(/[?#].*$/u, "").replace(/\/+$/u, "")}/${responseNumber}`;
  }
}

/** 本文リンクとスクロールバーで共通のサービス種別を返す。 */
function getResponseSocialUrlKind(hostname: string) {
  const lowerHost = hostname.toLowerCase();
  const host = lowerHost.startsWith("www.") ? lowerHost.slice(4) : lowerHost;
  return SOCIAL_URL_KINDS_BY_HOST.get(host) ?? null;
}

/**
 * 画像の丸印より優先されるリンクの候補が本文に残っているか判定する。
 * @param text 未走査の本文。URLの省略形も含む。
 * @returns X、YouTube、またはホストの正規化が必要なURLの候補があればtrue。
 */
export function mayContainResponseSocialUrl(text: string): boolean {
  const lower = text.toLowerCase();
  if (SOCIAL_HOSTS.some((host) => lower.includes(host))) return true;
  // 正規化で別のホストになり得るURLだけを残す。地の文やURLのパスは照合しない。
  for (let scheme = text.indexOf("://"); scheme >= 0; scheme = text.indexOf("://", scheme + 3)) {
    SIMPLE_HTTP_AUTHORITY_PATTERN.lastIndex = scheme + 3;
    if (!SIMPLE_HTTP_AUTHORITY_PATTERN.test(text)) return true;
  }
  return false;
}

/** 補正済みURLの表示種別と遷移先を、本文リンクと丸印で同じように判定する。 */
function classifyResponseUrlTarget(
  targetUrl: string,
  knownBoardUrls: ReadonlySet<string> | null,
  currentMarkerPriority = 0,
): ResponseUrlClassification | null {
  try {
    const url = new URL(targetUrl);
    const socialKind = getResponseSocialUrlKind(url.hostname);
    if (socialKind) return { kind: socialKind, boardDestination: null };
    if (currentMarkerPriority >= 2) return null;
    const mediaType = classifyParsedMediaUrlType(targetUrl, url);
    if (mediaType) return { kind: "media", boardDestination: null, mediaType };

    if (currentMarkerPriority >= 1) return null;
    const boardDestination = knownBoardUrls && getBulletinBoardDestination(url, knownBoardUrls);
    return { kind: boardDestination ? "board" : "other", boardDestination };
  } catch {
    return null;
  }
}

// スレッド形式と、標準のホスト名へ変換が必要なURLは本文と同じ解析を通す。
const POSSIBLE_THREAD_URL = /\.cgi|\.dat|liveedge|[\t\r\n]/i;
const COMPLEX_HOST = /:\/\/(?![a-z0-9.-]+(?=[:/?#\s]|$))/i;
const MAX_BOARD_HOST_PATTERN_LENGTH = 8192;
const boardHostPatterns = new WeakMap<ReadonlySet<string>, RegExp | null>();

/** 板ごとのパスを保持せず、正規化済みの板一覧につき一度だけホスト候補をまとめる。 */
function getBoardHostPattern(knownBoardUrls: ReadonlySet<string>) {
  const cached = boardHostPatterns.get(knownBoardUrls);
  if (cached !== undefined) return cached;
  const hosts = new Set<string>();
  let length = 0;
  for (const board of knownBoardUrls) {
    // 正規表現に渡せるASCIIのホストだけに限定し、大きすぎる一覧や数値ホストは通常判定へ戻す。
    const host = /^https:\/\/([a-z0-9.-]{1,253})(?=[:/])/.exec(board)?.[1];
    if (host && hosts.has(host)) continue;
    if (!host || /[\d.]$/.test(host) || length + host.length > MAX_BOARD_HOST_PATTERN_LENGTH) {
      boardHostPatterns.set(knownBoardUrls, null);
      return null;
    }
    hosts.add(host);
    length += host.length + 1;
  }
  const pattern = new RegExp(Array.from(hosts, (host) => host.replaceAll(".", "\\.")).join("|"), "i");
  boardHostPatterns.set(knownBoardUrls, pattern);
  return pattern;
}

/** 本文に板やスレッドの候補がなければ、Xや画像で分類を打ち切れる。 */
export function mayContainBoardDestination(text: string, knownBoardUrls: ReadonlySet<string>) {
  if (POSSIBLE_THREAD_URL.test(text)) return true;
  if (!knownBoardUrls.size) return false;
  return COMPLEX_HOST.test(text) || (getBoardHostPattern(knownBoardUrls)?.test(text) ?? true);
}

/**
 * 丸印の配色と優先順位に使うリンク種別を、本文リンクと同じ判定から取得する。
 * @param rawUrl 本文の末尾記号を分離済みのURL。
 * @param knownBoardUrls 正規化済みの既知の板URL集合。本文全体に板・スレッドの候補がない場合だけnull。
 * @param currentMarkerPriority 判定済みの丸印の優先度。通常リンクが1、画像が2、YouTubeが3、Xが4。
 * @returns 必要なリンクの分類。URLとして解釈できないか、優先度で除外できる場合はnull。
 */
export function classifyResponseLinkMarkerUrl(
  rawUrl: string,
  knownBoardUrls: ReadonlySet<string> | null,
  currentMarkerPriority = 0,
): ResponseUrlClassification | null {
  const directHost = DIRECT_SOCIAL_URL.exec(rawUrl)?.[1];
  if (directHost) {
    const kind = SOCIAL_URL_KINDS_BY_HOST.get(directHost.toLowerCase());
    if (kind) return { kind, boardDestination: null };
  }
  if (currentMarkerPriority > 0 && knownBoardUrls && mayContainBoardDestination(rawUrl, knownBoardUrls)) {
    return classifyResponseUrlTarget(normalizeIncompleteHttpUrl(rawUrl), knownBoardUrls);
  }
  if (currentMarkerPriority >= 4) return null;
  // 既知サービスと正規化が必要なホストは残し、単純な通常ホストだけを文字列から除外する。
  if (
    currentMarkerPriority > 0 &&
    SIMPLE_NON_SOCIAL_HTTP_HOST_PATTERN.test(rawUrl) &&
    (currentMarkerPriority >= 2 || !mayBeMediaUrl(rawUrl))
  ) {
    return null;
  }
  return classifyResponseUrlTarget(normalizeIncompleteHttpUrl(rawUrl), knownBoardUrls, currentMarkerPriority);
}

/**
 * レス本文中のURLを表示色と遷移方法に使う種別へ分類する。
 * @param rawUrl 本文から抽出したURL。
 * @param knownBoardUrls 正規化済みの既知の板URL集合。
 * @returns 文末記号を分離した表示URL、補正済み遷移先、種別、アプリ内遷移先。
 */
export function classifyResponseUrl(rawUrl: string, knownBoardUrls: ReadonlySet<string>): ResponseUrl {
  const { url, suffix } = splitHttpUrlSuffix(rawUrl);
  const targetUrl = normalizeIncompleteHttpUrl(url);
  // 解釈できない文字列も本文では通常リンクとして表示し、OS側の判定へ委ねる。
  const classification = classifyResponseUrlTarget(targetUrl, knownBoardUrls) ?? {
    kind: "other",
    boardDestination: null,
  };
  return { url, targetUrl, suffix, ...classification };
}
