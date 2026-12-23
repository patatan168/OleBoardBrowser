/** 再表示時の連続取得を避けるため、画像URLごとの直近の失敗を記録する。 */
const MEDIA_PREVIEW_FAILURE_LIMIT = 2_048;
const IMGUR_PREVIEW_FAILURE_COOLDOWN_MS = 60_000;
const IMGUR_PREVIEW_HOSTS = new Set(["imgur.com", "i.imgur.com", "m.imgur.com", "www.imgur.com"]);
const failedPreviewUrls = new Map<string, number | "manual">();

/** Imgurのアルバムまたは画像URLに再取得の方針を適用できるかを返す。 */
export function isImgurPreviewUrl(url: string): boolean {
  try {
    const { hostname, protocol } = new URL(url);
    return (protocol === "https:" || protocol === "http:") && IMGUR_PREVIEW_HOSTS.has(hostname);
  } catch {
    return false;
  }
}

/** 失敗を上限付きで記憶し、セルを作り直したときの短時間の再取得を抑える。 */
export function rememberMediaPreviewFailure(url: string, manualRetryOnly = false): void {
  if (isMediaAutoRetryBlocked(url)) return;
  failedPreviewUrls.delete(url);
  failedPreviewUrls.set(
    url,
    manualRetryOnly
      ? "manual"
      : isImgurPreviewUrl(url)
        ? Date.now() + IMGUR_PREVIEW_FAILURE_COOLDOWN_MS
        : Number.POSITIVE_INFINITY,
  );
  while (failedPreviewUrls.size > MEDIA_PREVIEW_FAILURE_LIMIT) {
    const oldestUrl = failedPreviewUrls.keys().next().value;
    if (typeof oldestUrl !== "string") break;
    failedPreviewUrls.delete(oldestUrl);
  }
}

/** 直近の失敗により自動取得を保留するURLかを返す。 */
export function hasMediaPreviewFailure(url: string): boolean {
  const expiresAt = failedPreviewUrls.get(url);
  return expiresAt !== undefined && (expiresAt === "manual" || expiresAt > Date.now());
}

/** 手動再取得を待つURLでは、別のデコーダーでも自動取得を開始しない。 */
export function isMediaAutoRetryBlocked(url: string): boolean {
  return failedPreviewUrls.get(url) === "manual";
}

/** 長押し再取得する画像URLの失敗状態を解除する。 */
export function forgetMediaPreviewFailure(url: string): void {
  failedPreviewUrls.delete(url);
}

/** 画像キャッシュ全削除時に、記憶した失敗状態もすべて解除する。 */
export function clearMediaPreviewFailures(): void {
  failedPreviewUrls.clear();
}
