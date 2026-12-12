/** 受信本文の実バイト数が上限を超えたことを示す。 */
export class BodyTooLargeError extends Error {}

/**
 * 申告サイズに依存せず、上限以内の本文だけをメモリへ読み込む。
 * @param message 読み取り対象。本文は消費される。
 * @param maximum 許可する最大バイト数。
 * @returns 受信したバイト列。
 * @throws BodyTooLargeError 上限超過時。残りの受信を中断する。
 */
export async function readLimitedBody(message: Request | Response, maximum: number): Promise<ArrayBuffer> {
  const reader = message.body?.getReader();
  if (!reader) return new ArrayBuffer(0);
  let body = new ArrayBuffer(Math.min(maximum, 64 * 1024));
  let bytes = new Uint8Array(body);
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maximum) {
        void reader.cancel().catch(() => {});
        throw new BodyTooLargeError("Body too large");
      }
      if (size > body.byteLength) {
        const expanded = new ArrayBuffer(Math.min(maximum, Math.max(size, body.byteLength * 2)));
        const expandedBytes = new Uint8Array(expanded);
        expandedBytes.set(bytes);
        body = expanded;
        bytes = expandedBytes;
      }
      bytes.set(value, size - value.byteLength);
    }
  } finally {
    reader.releaseLock();
  }
  return body.byteLength === size ? body : body.slice(0, size);
}
