/** 画像のサイズ確認と動画の読み込み開始を待つ上限。転送全体の期限とは独立。 */
export const MEDIA_RESPONSE_TIMEOUT_MS = 5_000;

/** fetchで取得できたステータスを保持し、表示用メッセージからの再解析を避ける。 */
export class MediaHttpError extends Error {
  readonly status: number;

  constructor(status: number, message = `HTTP ${status}`) {
    super(message);
    this.name = "MediaHttpError";
    this.status = status;
  }
}

/** アクセス拒否・未検出・削除済み・サービス停止の応答では手動再取得を待つ。 */
export function isManualRetryStatus(status: unknown): boolean {
  return status === 403 || status === 404 || status === 410 || status === 503;
}

/** SDKが文字列だけを渡す場合も、URLやファイル名の数字をHTTPステータスと混同しない。 */
export function getMediaHttpStatus(reason: unknown): number | undefined {
  const error = reason as {
    status?: unknown;
    statusCode?: unknown;
    responseCode?: unknown;
    error?: unknown;
    message?: unknown;
  } | null;
  const status = error?.status ?? error?.statusCode ?? error?.responseCode;
  if (typeof status === "number") return status;
  const message = typeof reason === "string" ? reason : (error?.message ?? error?.error);
  if (typeof message !== "string") return undefined;
  const match = /\b(?:HTTP(?:\/\d+(?:\.\d+)?)?|(?:status|response) code)[:\s(]+(\d{3})\b/i.exec(message);
  return match ? Number(match[1]) : undefined;
}

/** 自動再試行を止める応答だけを判定する。 */
export function shouldStopMediaAutoRetry(reason: unknown): boolean {
  return isManualRetryStatus(getMediaHttpStatus(reason));
}
