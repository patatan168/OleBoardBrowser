import type { ImageSource } from "expo-image";
import { Platform } from "react-native";
import { getHttpsMediaUrl } from "@/functions/media/mediaUrl";
import { getResponseLayoutTestMedia } from "@/functions/thread/responseLayoutTestMediaRegistry";

const WEB_PROXY_MEDIA_HOSTS = new Set(["files.catbox.moe", "litter.catbox.moe"]);
const MEDIA_USER_AGENT = "OleBoardBrowser/1.0";
// 正規化でホストが変わり得る入力は、通常URLの安価な除外へ含めない。
const POSSIBLE_CATBOX_URL_PATTERN = /catbox|xn--|[%\t\r\n\u0080-\uFFFF]/i;

/** 対象外の通常URLは解析せず、候補だけ正規化後のprotocol・ホストで厳密に判定する。 */
function isCatboxMediaUrl(url: string) {
  if (!POSSIBLE_CATBOX_URL_PATTERN.test(url)) return false;
  try {
    const target = new URL(url);
    return target.protocol === "https:" && WEB_PROXY_MEDIA_HOSTS.has(target.hostname.toLowerCase());
  } catch {
    return false;
  }
}

/**
 * Webで直接取得が不安定なCatboxメディアを、同一オリジンの取得URLへ変換する。
 * ネイティブとその他の配信元では元URLを維持する。
 * @param url 画像または動画の直接参照URL。
 * @returns 現在の実行環境でメディア取得に使うURL。
 */
export function getMediaRequestUrl(url: string) {
  const testMedia = getResponseLayoutTestMedia(url);
  if (testMedia) return testMedia.uri;
  const requestUrl = getHttpsMediaUrl(url);
  if (Platform.OS !== "web" || !isCatboxMediaUrl(requestUrl)) return requestUrl;
  return `/proxy?url=${encodeURIComponent(requestUrl)}`;
}

/**
 * Catboxをネイティブから取得する場合に、配信側のHTTP/2互換性問題を避けるヘッダーを返す。
 * @param url 画像または動画の直接参照URL。
 * @returns Catbox向けヘッダー。対象外またはWebではundefined。
 */
export function getMediaRequestHeaders(url: string) {
  if (Platform.OS === "web" || !isCatboxMediaUrl(getHttpsMediaUrl(url))) return undefined;
  return { "User-Agent": MEDIA_USER_AGENT };
}

/**
 * expo-imageへ渡す取得元を、Web proxyとネイティブ用ヘッダーへ適合させる。
 * @param url 画像の直接参照URL。
 * @returns expo-imageのsourceへ渡せるURLまたは画像ソース。
 */
export function getMediaImageSource(url: string): string | ImageSource {
  const requestUrl = getHttpsMediaUrl(url);
  const headers = getMediaRequestHeaders(requestUrl);
  if (headers) return { uri: requestUrl, headers, cacheKey: requestUrl };
  return getMediaRequestUrl(requestUrl);
}
