import { getMediaFileName } from "@/functions/media/mediaFileName";
import { MediaHttpError, shouldStopMediaAutoRetry } from "@/functions/media/mediaHttpFailure";
import { getMediaRequestUrl } from "@/functions/media/mediaRequestUrl";
import type { MediaLink } from "@/functions/media/mediaUrl";
import type {
  MediaSaveDirectory,
  SaveMediaBatchProgress,
  SaveMediaBatchResult,
  SaveMediaOptions,
  SaveMediaResult,
} from "@/functions/media/saveMedia";

/** Webの保存先はブラウザ設定で管理される。 */
export const canChooseMediaSaveDirectory = false;

/** Webではアプリが選択した保存先を保持できない。 */
export const canPersistMediaSaveDirectory = false;

/**
 * Webではブラウザ側が保存先を管理するため、アプリ内のディレクトリ選択には対応しない。
 * @throws 常に非対応エラー。
 */
export async function pickMediaSaveDirectory(_initialUri?: string | null): Promise<MediaSaveDirectory | null> {
  throw new Error("Web版の保存先はブラウザのダウンロード設定で指定してください");
}

/** ダウンロード用リンクをDOMへ一時追加し、ブラウザへ確実にクリックを通知する。 */
function clickDownloadLink(href: string, fileName: string, openInNewTab = false) {
  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.download = fileName;
  if (openInNewTab) {
    anchor.target = "_blank";
    anchor.rel = "noopener noreferrer";
  }
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

/**
 * WebではBlobをダウンロードし、CORS拒否時は元ファイルを別画面で開く。
 * @param media 保存対象のメディア情報。
 * @param _options Webではブラウザが保存先を管理するため使用しない設定。
 * @returns 保存完了、またはブラウザ表示へ切り替えた結果。
 */
export async function saveMedia(media: MediaLink, _options: SaveMediaOptions): Promise<SaveMediaResult> {
  const fileName = getMediaFileName(media);
  try {
    const response = await fetch(getMediaRequestUrl(media.previewUrl));
    if (!response.ok) throw new MediaHttpError(response.status);
    const objectUrl = URL.createObjectURL(await response.blob());
    clickDownloadLink(objectUrl, fileName);
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1_000);
    return "saved";
  } catch (reason) {
    if (shouldStopMediaAutoRetry(reason)) throw reason;
    clickDownloadLink(media.previewUrl, fileName, true);
    return "opened";
  }
}

/**
 * Webでは選択メディアごとにブラウザのダウンロードを開始する。
 * @param mediaItems 保存対象のメディア一覧。
 * @param options Webでは利用しない保存先設定。
 * @param onProgress 完了件数を通知する処理。
 * @returns ダウンロード・別画面表示・失敗の件数。
 */
export async function saveMediaBatch(
  mediaItems: readonly MediaLink[],
  options: SaveMediaOptions,
  onProgress?: SaveMediaBatchProgress,
): Promise<SaveMediaBatchResult> {
  let saved = 0;
  let opened = 0;
  let failed = 0;
  for (const media of mediaItems) {
    try {
      const result = await saveMedia(media, options);
      if (result === "saved") saved += 1;
      else if (result === "opened") opened += 1;
    } catch {
      failed += 1;
    }
    onProgress?.(saved + opened + failed, mediaItems.length);
  }
  return { saved, opened, failed, cancelled: false };
}
