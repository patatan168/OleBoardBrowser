/** 板のURL表記を検証し、BBSMENUの相対リンクを解決する。 */

/**
 * 指定された通信方式を維持して掲示板URLを正規化する。
 * @param rawUrl 掲示板、BBSMENU、または板一覧内のURL。
 * @returns 正規化したURL。解釈できない場合は入力値。
 */
export function normalizeHttpBoardUrl(rawUrl: string): string {
  return resolveHttpBoardUrl(rawUrl) ?? rawUrl;
}

/** 相対URLを解決し、認証情報を含まないHTTP(S)だけを返す。解釈できない場合はnullを返す。 */
export function resolveHttpBoardUrl(rawUrl: string, base?: string): string | null {
  try {
    const url = new URL(rawUrl, base);
    if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

/**
 * HTTPで指定された掲示板の読み込みはHTTPSから試し、失敗時に元のURLを使う。
 * @returns 読み込み結果と、その後の板操作に使うURL。
 */
export async function readPreferredBoardUrl<T>(
  url: string,
  read: (target: string, signal?: AbortSignal) => Promise<T>,
  signal?: AbortSignal,
) {
  if (signal?.aborted) throw signal.reason ?? new Error("掲示板の取得を中断しました");
  if (/^http:\/\//iu.test(url)) {
    const secureUrl = url.replace(/^http:/iu, "https:");
    try {
      return { url: secureUrl, value: await read(secureUrl, signal) };
    } catch (error) {
      if (signal?.aborted) throw error;
    }
  }
  return { url, value: await read(url, signal) };
}
