import {
  deleteSensitiveValue,
  loadSensitiveValue,
  preloadSensitiveValue,
  saveSensitiveValue,
} from "@/functions/common/sensitiveStorage";

// Monazilla UAを強制したWebViewで発行された認証Cookieは再利用しない。
const HARUHI_AUTH_STORAGE_PREFIX = "haruhi-auth-v3:";

export type HaruhiAuthSession = {
  cookie: string;
  userAgent: string;
};

/** URLを認証情報の保存先キーへ変換する。 */
function getHaruhiAuthStorageKey(url: string) {
  return `${HARUHI_AUTH_STORAGE_PREFIX}${new URL(url).origin}`;
}

/** 保存値を検証し、投稿に使用できる認証セッションへ変換する。 */
function parseHaruhiAuthSession(stored: string | null): HaruhiAuthSession | null {
  if (!stored) return null;
  try {
    const parsed = JSON.parse(stored) as Partial<HaruhiAuthSession>;
    if (
      typeof parsed.cookie !== "string" ||
      typeof parsed.userAgent !== "string" ||
      !hasHaruhiAgreementCookie(parsed.cookie)
    ) {
      return null;
    }
    return { cookie: parsed.cookie, userAgent: parsed.userAgent };
  } catch {
    return null;
  }
}

/** WebViewで取得した同意鍵を含むCookieか判定する。 */
export function hasHaruhiAgreementCookie(cookie: string) {
  return /(?:^|;\s*)WrtAgreementKey=[^;\s]+/u.test(cookie);
}

/** はるひ板の同意鍵Cookieと発行時User-Agentを端末へ保存する。 */
export async function saveHaruhiAuthSession(url: string, session: HaruhiAuthSession) {
  if (!hasHaruhiAgreementCookie(session.cookie) || !session.userAgent.trim()) {
    throw new Error("はるひ板の認証情報を取得できませんでした");
  }
  const storageKey = getHaruhiAuthStorageKey(url);
  await saveSensitiveValue(storageKey, JSON.stringify(session));
}

/**
 * 投稿画面の表示中に認証情報を先読みし、終了時に復号済み値を解放する。
 * @param url はるひ板URL。
 * @returns この先読みだけが保持する値を解放する関数。
 */
export function preloadHaruhiAuthSession(url: string) {
  return preloadSensitiveValue(getHaruhiAuthStorageKey(url));
}

/** 保存済みのはるひ板認証情報を取得する。 */
export async function loadHaruhiAuthSession(url: string): Promise<HaruhiAuthSession | null> {
  const storageKey = getHaruhiAuthStorageKey(url);
  return parseHaruhiAuthSession(await loadSensitiveValue(storageKey));
}

/** 失効したはるひ板認証情報を削除する。 */
export async function clearHaruhiAuthSession(url: string) {
  const storageKey = getHaruhiAuthStorageKey(url);
  await deleteSensitiveValue(storageKey);
}
