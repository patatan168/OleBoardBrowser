import { createResponseAbortError, runResponseRequest } from "./responseRequest.ts";

type ReadableResponse = Pick<Response, "arrayBuffer" | "body">;

export type ResponseBytesChunkObserver = (chunk: Uint8Array, receivedByteLength: number) => void;

/** テキスト本文が1byteも進まないまま待機できる最大時間。 */
export const RESPONSE_BODY_INACTIVITY_TIMEOUT_MS = 60_000;

/** 無通信状態が期限を超えたことを呼び出し元へ伝えるエラーを作成する。 */
function createInactivityTimeoutError(inactivityTimeoutMs: number) {
  const seconds = Math.max(1, Math.ceil(inactivityTimeoutMs / 1_000));
  const error = new Error(`応答本文の受信が${seconds}秒間停止しました`);
  error.name = "TimeoutError";
  return error;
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
  if (signal?.aborted) throw createResponseAbortError();
  const readTimeoutMs =
    Number.isFinite(inactivityTimeoutMs) && inactivityTimeoutMs > 0
      ? inactivityTimeoutMs
      : RESPONSE_BODY_INACTIVITY_TIMEOUT_MS;

  const options = { signal, timeoutMs: readTimeoutMs, timeoutError: createInactivityTimeoutError };
  const reader = response.body?.getReader();
  if (!reader) {
    const bytes = new Uint8Array(await runResponseRequest({ ...options, start: () => response.arrayBuffer() }));
    if (signal?.aborted) throw createResponseAbortError();
    if (bytes.byteLength) onChunk?.(bytes, bytes.byteLength);
    if (signal?.aborted) throw createResponseAbortError();
    return bytes;
  }

  const chunks: Uint8Array[] = [];
  let totalByteLength = 0;
  let lastProgress = performance.now();
  let stopped = false;
  const consume = async () => {
    while (!stopped) {
      const result = await reader.read();
      if (stopped || result.done) return;
      if (!result.value.byteLength) continue;
      chunks.push(result.value);
      totalByteLength += result.value.byteLength;
      onChunk?.(result.value, totalByteLength);
      lastProgress = performance.now();
    }
  };
  try {
    await runResponseRequest({
      ...options,
      start: consume,
      stop: () => {
        stopped = true;
        void reader.cancel().catch(() => undefined);
      },
      lastProgress: () => lastProgress,
    });
    if (signal?.aborted) throw createResponseAbortError();
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // 終端処理中のreaderはGCへ任せる。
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
