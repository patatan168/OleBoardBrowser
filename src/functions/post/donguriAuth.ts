import { Platform } from "react-native";
import { readResponseText } from "@/functions/common/readResponseBytes";
import { deleteSensitiveValue, loadSensitiveValue, saveSensitiveValue } from "@/functions/common/sensitiveStorage";
import {
  getBbsCookieStorageKey,
  getBbsCookieValue,
  getResponseSetCookieHeaders,
  mergeBbsSetCookieHeaders,
  removeBbsCookie,
} from "@/functions/post/bbsCookie";
import {
  isDonguriLoginPage,
  parseDonguriAccountLabel,
  parseDonguriAuthError,
} from "@/functions/post/donguriAuthProtocol";

export const DONGURI_ORIGIN = "https://donguri.5ch.io";
const DONGURI_COOKIE_KEY = getBbsCookieStorageKey(new URL(DONGURI_ORIGIN));
const USER_AGENT = "Monazilla/1.00 (OleBoardBrowser/1.0)";

export type DonguriAuthStatus = {
  loggedIn: boolean;
  accountLabel: string | null;
};

/** Webでは同一オリジン中継、ネイティブでは公式サイトへ直接送るURLを作る。 */
function getRequestUrl(path: "/" | "/login" | "/logout") {
  const url = `${DONGURI_ORIGIN}${path}`;
  return Platform.OS === "web" ? `/proxy?url=${encodeURIComponent(url)}` : url;
}

/** どんぐり公式サイト向けの認証ヘッダーを実行環境別に作る。 */
function getRequestHeaders(cookie: string, form = false): Record<string, string> {
  return {
    ...(form ? { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8" } : {}),
    "User-Agent": USER_AGENT,
    ...(Platform.OS === "web"
      ? {
          "X-Ore-Referer": `${DONGURI_ORIGIN}/`,
          ...(cookie ? { "X-Ore-Cookie": cookie } : {}),
        }
      : {
          Origin: DONGURI_ORIGIN,
          Referer: `${DONGURI_ORIGIN}/`,
          ...(cookie ? { Cookie: cookie } : {}),
        }),
  };
}

/** 認証応答のCookieを既存の投稿用Cookieへ統合して保存する。 */
async function consumeDonguriCookies(cookie: string, response: Response): Promise<string> {
  const nextCookie = mergeBbsSetCookieHeaders(cookie, getResponseSetCookieHeaders(response.headers));
  if (nextCookie) await saveSensitiveValue(DONGURI_COOKIE_KEY, nextCookie);
  else await deleteSensitiveValue(DONGURI_COOKIE_KEY);
  return nextCookie;
}

/** 端末にどんぐりCookieが保存されているか、通信せず確認する。 */
export async function loadDonguriAuthStatus(): Promise<DonguriAuthStatus> {
  const cookie = (await loadSensitiveValue(DONGURI_COOKIE_KEY)) ?? "";
  return { loggedIn: getBbsCookieValue(cookie, "acorn") !== null, accountLabel: null };
}

/** どんぐり基地へ問い合わせ、現在のCookieがログイン済みか確認する。 */
export async function refreshDonguriAuthStatus(): Promise<DonguriAuthStatus> {
  let cookie = (await loadSensitiveValue(DONGURI_COOKIE_KEY)) ?? "";
  if (!getBbsCookieValue(cookie, "acorn")) return { loggedIn: false, accountLabel: null };

  const response = await fetch(getRequestUrl("/"), {
    credentials: "omit",
    headers: getRequestHeaders(cookie),
  });
  cookie = await consumeDonguriCookies(cookie, response);
  if (!response.ok) throw new Error(`どんぐりシステムの状態を確認できませんでした（HTTP ${response.status}）`);
  const body = await readResponseText(response);
  if (!getBbsCookieValue(cookie, "acorn") || isDonguriLoginPage(body)) {
    const nextCookie = removeBbsCookie(cookie, "acorn");
    if (nextCookie) await saveSensitiveValue(DONGURI_COOKIE_KEY, nextCookie);
    else await deleteSensitiveValue(DONGURI_COOKIE_KEY);
    return { loggedIn: false, accountLabel: null };
  }
  return { loggedIn: true, accountLabel: parseDonguriAccountLabel(body) };
}

/** メールアドレスとパスワードを公式認証サーバーへ送り、acorn Cookieを投稿用保存先へ反映する。 */
export async function loginDonguri(email: string, password: string): Promise<DonguriAuthStatus> {
  const normalizedEmail = email.trim();
  if (!normalizedEmail || !password) throw new Error("メールアドレスとパスワードを入力してください");

  const storedCookie = (await loadSensitiveValue(DONGURI_COOKIE_KEY)) ?? "";
  let cookie = removeBbsCookie(storedCookie, "acorn");
  if (cookie) await saveSensitiveValue(DONGURI_COOKIE_KEY, cookie);
  else await deleteSensitiveValue(DONGURI_COOKIE_KEY);
  const response = await fetch(getRequestUrl("/login"), {
    method: "POST",
    credentials: "omit",
    redirect: Platform.OS === "web" ? "follow" : "manual",
    headers: getRequestHeaders(cookie, true),
    body: new URLSearchParams({ email: normalizedEmail, password }).toString(),
  });
  cookie = await consumeDonguriCookies(cookie, response);
  const body = await readResponseText(response);
  if (!getBbsCookieValue(cookie, "acorn")) throw new Error(parseDonguriAuthError(body));
  return refreshDonguriAuthStatus();
}

/** 公式ログアウトを試行した後、投稿確認Cookieを残してacornだけを端末から削除する。 */
export async function logoutDonguri(): Promise<void> {
  const cookie = (await loadSensitiveValue(DONGURI_COOKIE_KEY)) ?? "";
  if (getBbsCookieValue(cookie, "acorn")) {
    try {
      await fetch(getRequestUrl("/logout"), {
        credentials: "omit",
        redirect: Platform.OS === "web" ? "follow" : "manual",
        headers: getRequestHeaders(cookie),
      });
    } catch {
      // 通信に失敗しても端末側の認証Cookieは確実に破棄する。
    }
  }
  const nextCookie = removeBbsCookie(cookie, "acorn");
  if (nextCookie) await saveSensitiveValue(DONGURI_COOKIE_KEY, nextCookie);
  else await deleteSensitiveValue(DONGURI_COOKIE_KEY);
}
