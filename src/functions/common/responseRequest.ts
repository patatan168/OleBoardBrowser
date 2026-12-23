type ResponseRequest<T> = {
  start: () => Promise<T>;
  signal?: AbortSignal;
  timeoutMs: number;
  timeoutError: (timeoutMs: number) => Error;
  stop?: () => void;
  lastProgress?: () => number;
};

/** ヘッダー待ちと本文読み取りの中断を同じ名前で通知する。 */
export function createResponseAbortError() {
  const error = new Error("取得を中断しました");
  error.name = "AbortError";
  return error;
}

/** 監視を登録してから通信を開始し、失敗・中断・無通信期限のいずれでも一度だけ停止する。 */
export function runResponseRequest<T>({
  start,
  signal,
  timeoutMs,
  timeoutError,
  stop,
  lastProgress,
}: ResponseRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    function cleanup() {
      settled = true;
      signal?.removeEventListener("abort", handleAbort);
      if (timer !== undefined) clearTimeout(timer);
    }

    function fail(reason: unknown) {
      if (settled) return;
      cleanup();
      reject(reason);
      try {
        stop?.();
      } catch {
        // 中断処理自身の失敗で本来のエラーを上書きしない。
      }
    }

    function handleAbort() {
      fail(createResponseAbortError());
    }

    // 本文は受信ごとにタイマーを再登録せず、期限に達したときだけ残り時間を計算する。
    function checkInactivity() {
      if (settled) return;
      const remaining = lastProgress ? timeoutMs - (performance.now() - lastProgress()) : 0;
      if (remaining > 0) {
        timer = setTimeout(checkInactivity, Math.ceil(remaining));
        return;
      }
      fail(timeoutError(timeoutMs));
    }

    if (signal?.aborted) return handleAbort();
    signal?.addEventListener("abort", handleAbort, { once: true });
    timer = setTimeout(checkInactivity, timeoutMs);
    try {
      start().then((value) => {
        if (settled) return;
        cleanup();
        resolve(value);
      }, fail);
    } catch (reason) {
      fail(reason);
    }
  });
}
