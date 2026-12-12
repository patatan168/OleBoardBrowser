/** 掲示板や設定から受け取った外部リンクを検証し、起動先と同じ形式へ正規化する。 */
const EXTERNAL_APP_HOSTS = new Set([
  "x.com",
  "mobile.x.com",
  "twitter.com",
  "mobile.twitter.com",
  "youtube.com",
  "m.youtube.com",
  "youtu.be",
]);

/** 認証情報を含まない絶対HTTP(S) URLだけを外部アプリへ渡せる形式にする。 */
export function parseExternalHttpUrl(rawUrl: string): URL | null {
  if (!/^https?:\/\//iu.test(rawUrl)) return null;
  try {
    const url = new URL(rawUrl);
    if ((url.protocol !== "http:" && url.protocol !== "https:") || !url.hostname || url.username || url.password) {
      return null;
    }
    return url;
  } catch {
    return null;
  }
}

/** 標準ポートの既知X・YouTube URLを対応アプリへ渡す。 */
export function shouldOpenInExternalApp(url: URL) {
  return !url.port && EXTERNAL_APP_HOSTS.has(url.hostname.toLowerCase().replace(/^www\./, ""));
}
