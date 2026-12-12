type ReadableResponse = Pick<Response, "arrayBuffer" | "body">;

export type ResponseBytesChunkObserver = (chunk: Uint8Array, receivedByteLength: number) => void;

/** テキスト本文が1byteも進まないまま待機できる最大時間。 */
export const RESPONSE_BODY_INACTIVITY_TIMEOUT_MS = 60_000;

/** 取得中断を呼び出し元で識別できる標準名のエラーを作成する。 */
function createAbortError() {
  const error = new Error("取得を中断しました");
  error.name = "AbortError";
  return error;
}

/** 無通信状態が期限を超えたことを呼び出し元へ伝えるエラーを作成する。 */
function createInactivityTimeoutError(inactivityTimeoutMs: number) {
  const seconds = Math.max(1, Math.ceil(inactivityTimeoutMs / 1_000));
  const error = new Error(`応答本文の受信が${seconds}秒間停止しました`);
  error.name = "TimeoutError";
  return error;
}

/** 保留中のストリーム読取を破棄する。中断処理自身の失敗は元の中断結果を妨げない。 */
function cancelReader(reader: ReadableStreamDefaultReader<Uint8Array>) {
  try {
    void reader.cancel().catch(() => undefined);
  } catch {
    // 既に閉じたreaderはそのまま破棄する。
  }
}

/** 1回の本文読取を中断または無通信期限で必ず解放する。 */
function waitForRequest<T>(
  request: Promise<T>,
  signal: AbortSignal | undefined,
  inactivityTimeoutMs: number,
  stopRequest?: () => void,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    let inactivityTimer: ReturnType<typeof setTimeout> | null = null;

    function cleanup() {
      signal?.removeEventListener("abort", handleAbort);
      if (inactivityTimer !== null) clearTimeout(inactivityTimer);
    }

    function stopSafely() {
      try {
        stopRequest?.();
      } catch {
        // 待機解除後の後始末エラーは元の中断・timeout結果を妨げない。
      }
    }

    function rejectOnce(reason: unknown, stop: boolean) {
      if (settled) return;
      settled = true;
      cleanup();
      reject(reason);
      if (stop) stopSafely();
    }

    function handleAbort() {
      rejectOnce(createAbortError(), true);
    }

    if (signal?.aborted) {
      handleAbort();
      return;
    }
    signal?.addEventListener("abort", handleAbort, { once: true });
    inactivityTimer = setTimeout(() => {
      rejectOnce(createInactivityTimeoutError(inactivityTimeoutMs), true);
    }, inactivityTimeoutMs);
    request.then(
      (value) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(value);
      },
      (reason) => {
        rejectOnce(reason, false);
      },
    );
  });
}

/**
 * Fetch応答をストリームで最後まで読み、連続したバイト列へ結合する。
 * Expo 57のiOSでbuffered body読取が通信断後に保留し続ける問題を避けるため、bodyがあればstreamを優先する。
 *
 * @param response 読み取るFetch応答。
 * @param signal 呼び出し元の中断シグナル。
 * @param inactivityTimeoutMs chunk間の無通信を待つ時間。DAT・板本文では既定60秒。
 * @param onChunk ストリーム受信ごとに、新しいバイト列と累積受信量を通知する処理。
 * @returns 応答本文のバイト列。
 * @throws 通信、ストリーム、または中断エラー。
 */
export async function readResponseBytes(
  response: ReadableResponse,
  signal?: AbortSignal,
  inactivityTimeoutMs = RESPONSE_BODY_INACTIVITY_TIMEOUT_MS,
  onChunk?: ResponseBytesChunkObserver,
): Promise<Uint8Array> {
  if (signal?.aborted) throw createAbortError();
  const readTimeoutMs =
    Number.isFinite(inactivityTimeoutMs) && inactivityTimeoutMs > 0
      ? inactivityTimeoutMs
      : RESPONSE_BODY_INACTIVITY_TIMEOUT_MS;

  const reader = response.body?.getReader();
  if (!reader) {
    const arrayBufferRequest = response.arrayBuffer();
    const bytes = new Uint8Array(await waitForRequest(arrayBufferRequest, signal, readTimeoutMs));
    onChunk?.(bytes, bytes.byteLength);
    return bytes;
  }

  const chunks: Uint8Array[] = [];
  let totalByteLength = 0;
  try {
    while (true) {
      const result = await waitForRequest(reader.read(), signal, readTimeoutMs, () => cancelReader(reader));
      if (result.done) break;
      chunks.push(result.value);
      totalByteLength += result.value.byteLength;
      onChunk?.(result.value, totalByteLength);
    }
    if (signal?.aborted) throw createAbortError();
  } finally {
    if (!signal?.aborted) {
      try {
        reader.releaseLock();
      } catch {
        // 終端処理中のreaderはGCへ任せる。
      }
    }
  }

  if (chunks.length === 1) return chunks[0];
  const bytes = new Uint8Array(totalByteLength);
  let writeOffset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, writeOffset);
    writeOffset += chunk.byteLength;
  }
  return bytes;
}
