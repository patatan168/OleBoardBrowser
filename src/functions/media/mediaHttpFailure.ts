/** fetchで取得できたステータスを保持し、表示用メッセージからの再解析を避ける。 */
export class MediaHttpError extends Error {
  readonly status: number;

  constructor(status: number, message = `HTTP ${status}`) {
    super(message);
    this.name = "MediaHttpError";
    this.status = status;
  }
}

/** 未検出・削除済み・サービス停止の応答では手動再取得を待つ。 */
export function isManualRetryStatus(status: unknown): boolean {
  return status === 404 || status === 410 || status === 503;
}

/** SDKが文字列だけを渡す場合も、URLやファイル名の数字をHTTPステータスと混同しない。 */
export function shouldStopMediaAutoRetry(reason: unknown): boolean {
  const error = reason as {
    status?: unknown;
    statusCode?: unknown;
    responseCode?: unknown;
    error?: unknown;
    message?: unknown;
  } | null;
  const status = error?.status ?? error?.statusCode ?? error?.responseCode;
  if (typeof status === "number") return isManualRetryStatus(status);
  const message = typeof reason === "string" ? reason : (error?.message ?? error?.error);
  if (typeof message !== "string") return false;
  const match = /\b(?:HTTP(?:\/\d+(?:\.\d+)?)?|(?:status|response) code)[:\s(]+(\d{3})\b/i.exec(message);
  return isManualRetryStatus(Number(match?.[1]));
}
