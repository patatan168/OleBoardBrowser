import { runResponseRequest } from "./responseRequest.ts";

/** 応答開始を待てる無通信時間。低速回線でも応答が始まれば本文側の期限へ引き継ぐ。 */
export const RESPONSE_HEADER_INACTIVITY_TIMEOUT_MS = 60_000;

/** 応答開始を確認できないまま期限を超えたことを通知する。 */
function createResponseTimeoutError(timeoutMs: number) {
  const seconds = Math.max(1, Math.ceil(timeoutMs / 1_000));
  const error = new Error(`応答の開始を${seconds}秒間確認できませんでした`);
  error.name = "TimeoutError";
  return error;
}

/**
 * AbortSignal対応の非同期要求を、応答開始または期限まで待つ。
 *
 * @param request 内部Signalを受け取り、応答開始時に解決する要求。
 * @param signal 画面遷移など、呼び出し元からの中断Signal。
 * @param timeoutMs 応答開始を待つ最大無通信時間。
 * @returns 要求が返した応答。
 * @throws 呼び出し元の中断時はAbortError、期限超過時はTimeoutError。
 */
export function waitForResponse<T>(
  request: (signal: AbortSignal) => Promise<T>,
  signal?: AbortSignal,
  timeoutMs = RESPONSE_HEADER_INACTIVITY_TIMEOUT_MS,
): Promise<T> {
  const controller = new AbortController();
  const waitTimeoutMs = Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : RESPONSE_HEADER_INACTIVITY_TIMEOUT_MS;

  return runResponseRequest({
    // ヘッダー待ちの監視が終わっても、本文通信へ呼び出し元の中断を届ける。
    start: () => request(signal ? AbortSignal.any([signal, controller.signal]) : controller.signal),
    signal,
    timeoutMs: waitTimeoutMs,
    timeoutError: createResponseTimeoutError,
    stop: () => controller.abort(),
  });
}
