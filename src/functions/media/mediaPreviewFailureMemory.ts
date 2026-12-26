/** 再表示時の連続取得を避けるため、画像URLごとの直近の失敗を記録する。 */
import { setRecentEntry } from "../common/setRecentEntry.ts";

const MEDIA_PREVIEW_FAILURE_LIMIT = 2_048;
const IMGUR_PREVIEW_FAILURE_COOLDOWN_MS = 60_000;
const IMGUR_PREVIEW_HOSTS = new Set(["imgur.com", "i.imgur.com", "m.imgur.com", "www.imgur.com"]);
const failedPreviewUrls = new Map<string, number | "manual" | "missing">();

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
  setRecentEntry(
    failedPreviewUrls,
    url,
    manualRetryOnly
      ? "manual"
      : isImgurPreviewUrl(url)
        ? Date.now() + IMGUR_PREVIEW_FAILURE_COOLDOWN_MS
        : Number.POSITIVE_INFINITY,
    MEDIA_PREVIEW_FAILURE_LIMIT,
  );
}

/** 配信されなかった別サイズを記憶し、再表示時に同じ404を繰り返さない。 */
export function rememberMissingThumbnail(url: string): void {
  setRecentEntry(failedPreviewUrls, url, "missing", MEDIA_PREVIEW_FAILURE_LIMIT);
}

/** 通信障害やアクセス拒否は別サイズへの切り替え対象に含めない。 */
export function isMissingThumbnail(url: string): boolean {
  return failedPreviewUrls.get(url) === "missing";
}

/** 直近の失敗により自動取得を保留するURLかを返す。 */
export function hasMediaPreviewFailure(url: string): boolean {
  const expiresAt = failedPreviewUrls.get(url);
  return expiresAt !== undefined && (typeof expiresAt === "string" || expiresAt > Date.now());
}

/** 手動再取得を待つURLでは、別のデコーダーでも自動取得を開始しない。 */
export function isMediaAutoRetryBlocked(url: string): boolean {
  return typeof failedPreviewUrls.get(url) === "string";
}

/** 長押し再取得する画像URLの失敗状態を解除する。 */
export function forgetMediaPreviewFailure(url: string): void {
  failedPreviewUrls.delete(url);
}

/** 画像キャッシュ全削除時に、記憶した失敗状態もすべて解除する。 */
export function clearMediaPreviewFailures(): void {
  failedPreviewUrls.clear();
}
