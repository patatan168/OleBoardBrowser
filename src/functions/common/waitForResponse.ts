/** 応答開始を待てる無通信時間。低速回線でも応答が始まれば本文側の期限へ引き継ぐ。 */
export const RESPONSE_HEADER_INACTIVITY_TIMEOUT_MS = 60_000;

/** 呼び出し元の中断を、通信APIに依存せず同じ形で通知する。 */
function createAbortError() {
  const error = new Error("取得を中断しました");
  error.name = "AbortError";
  return error;
}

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

  return new Promise<T>((resolve, reject) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    function cleanup() {
      signal?.removeEventListener("abort", handleAbort);
      if (timer !== null) clearTimeout(timer);
    }

    function settleReject(reason: unknown) {
      if (settled) return;
      settled = true;
      cleanup();
      reject(reason);
      try {
        controller.abort();
      } catch {
        // 中断済みの実装差は、呼び出し元へ返す本来の理由を妨げない。
      }
    }

    function handleAbort() {
      settleReject(createAbortError());
    }

    if (signal?.aborted) {
      handleAbort();
      return;
    }
    signal?.addEventListener("abort", handleAbort, { once: true });
    timer = setTimeout(() => settleReject(createResponseTimeoutError(waitTimeoutMs)), waitTimeoutMs);

    try {
      // ヘッダー待ちのlistenerを解除した後も、本文通信へ呼び出し元の中断を届ける。
      request(signal ? AbortSignal.any([signal, controller.signal]) : controller.signal).then(
        (value) => {
          if (settled) return;
          settled = true;
          cleanup();
          resolve(value);
        },
        (reason) => settleReject(reason),
      );
    } catch (reason) {
      settleReject(reason);
    }
  });
}
