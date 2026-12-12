const COOKIE_KEY_PREFIX = "bbs-cookie-v1:";

/** HTTPSの既存キーを保ち、平文HTTPと標準外ポートを5ch共通Cookieから分離する。 */
export function getBbsCookieStorageKey(url: URL) {
  if (url.protocol === "http:") return `${COOKIE_KEY_PREFIX}http://${url.host}`;
  const { hostname } = url;
  const isFiveCh = ["5ch.net", "5ch.io"].some((domain) => hostname === domain || hostname.endsWith(`.${domain}`));
  // 既存端末のどんぐりCookieを移行なしで引き継ぐため、保存キー名は旧ドメインのまま維持する。
  const cookieScope = isFiveCh && !url.port ? "5ch.net" : url.host;
  return `${COOKIE_KEY_PREFIX}${cookieScope}`;
}

/** Set-CookieのExpires内にあるカンマを避け、Cookieごとの文字列へ分割する。 */
function splitSetCookieHeader(header: string) {
  return header.split(/,(?=\s*[^\s;,=]+=[^;,]*)/u);
}

/** Cookieリクエストヘッダーを、名前をキーとするMapへ変換する。 */
function parseCookieHeader(header: string) {
  const cookies = new Map<string, string>();
  for (const pair of header.split(";")) {
    const separatorIndex = pair.indexOf("=");
    if (separatorIndex <= 0) continue;
    const name = pair.slice(0, separatorIndex).trim();
    const value = pair.slice(separatorIndex + 1).trim();
    if (name) cookies.set(name, value);
  }
  return cookies;
}

/** Cookieヘッダーから指定名の値を取得する。 */
export function getBbsCookieValue(cookie: string, name: string): string | null {
  const value = parseCookieHeader(cookie).get(name);
  return value === undefined ? null : value;
}

/** Cookieヘッダーから指定名だけを除き、他の認証Cookieを維持する。 */
export function removeBbsCookie(cookie: string, name: string): string {
  const cookies = parseCookieHeader(cookie);
  cookies.delete(name);
  return [...cookies].map(([cookieName, value]) => `${cookieName}=${value}`).join("; ");
}

/** expo/fetchまたはWeb中継の応答から、欠落させずSet-Cookieを取得する。 */
export function getResponseSetCookieHeaders(headers: Headers): string[] {
  const proxiedHeader = headers.get("x-ore-set-cookie");
  if (proxiedHeader) return [proxiedHeader];
  const getSetCookie = (headers as Headers & { getSetCookie?: () => string[] }).getSetCookie;
  const separateHeaders = getSetCookie?.call(headers) ?? [];
  if (separateHeaders.length > 0) return separateHeaders;
  const combinedHeader = headers.get("set-cookie");
  return combinedHeader ? [combinedHeader] : [];
}

/** Set-Cookieが明示的にCookieを失効させているか判定する。 */
function isExpiredSetCookie(attributes: readonly string[], now: number) {
  for (const attribute of attributes) {
    const [rawName, ...rawValueParts] = attribute.split("=");
    const name = rawName?.trim().toLowerCase();
    const value = rawValueParts.join("=").trim();
    if (name === "max-age" && Number(value) <= 0) return true;
    if (name === "expires") {
      const expiresAt = Date.parse(value);
      if (Number.isFinite(expiresAt) && expiresAt <= now) return true;
    }
  }
  return false;
}

/**
 * 保存済みCookieへSet-Cookieの更新分だけをマージする。
 * @param currentCookie 現在送信しているCookieヘッダー。
 * @param setCookieHeader 投稿先が返したSet-Cookieヘッダー。
 * @param now 失効日時判定に使う現在時刻。
 * @returns 次回のCookieリクエストヘッダー。失効済みCookieは除外される。
 */
export function mergeBbsCookies(currentCookie: string, setCookieHeader: string, now = Date.now()) {
  const cookies = parseCookieHeader(currentCookie);

  for (const setCookie of splitSetCookieHeader(setCookieHeader)) {
    const [pair = "", ...attributes] = setCookie.split(";");
    const separatorIndex = pair.indexOf("=");
    if (separatorIndex <= 0) continue;
    const name = pair.slice(0, separatorIndex).trim();
    const value = pair.slice(separatorIndex + 1).trim();
    if (!name) continue;
    if (!value || isExpiredSetCookie(attributes, now)) cookies.delete(name);
    else cookies.set(name, value);
  }

  return [...cookies].map(([name, value]) => `${name}=${value}`).join("; ");
}

/**
 * 複数行のSet-Cookieを順番にマージし、MonaTicketなど同時更新された値を保持する。
 * @param currentCookie 現在送信しているCookieヘッダー。
 * @param setCookieHeaders 応答から取得したSet-Cookieヘッダー群。
 * @param now 失効日時判定に使う現在時刻。
 * @returns 次回のCookieリクエストヘッダー。
 */
export function mergeBbsSetCookieHeaders(currentCookie: string, setCookieHeaders: readonly string[], now = Date.now()) {
  return setCookieHeaders.reduce((cookie, header) => mergeBbsCookies(cookie, header, now), currentCookie);
}
