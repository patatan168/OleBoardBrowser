/**
 * 206応答が要求位置からDAT末尾まで欠損なく続くかを検証し、保存可能な全体長を返す。
 * 行やマルチバイト文字の途中で分割された本文を個別decodeしないよう、中間区間は拒否する。
 *
 * @param contentRange Content-Rangeヘッダー値。
 * @param expectedStart 要求したRangeの開始位置。
 * @param receivedByteLength 実際に受信した本文のバイト数。
 * @returns 検証済みのDAT全体長。不整合または途中までの応答はnull。
 */
export function resolvePartialDatByteLength(
  contentRange: string | null,
  expectedStart: number,
  receivedByteLength: number,
) {
  const match = contentRange?.match(/^bytes ([0-9]+)-([0-9]+)\/([0-9]+|\*)$/);
  if (!match) return null;
  const start = Number(match[1]);
  const end = Number(match[2]);
  const total = match[3] === "*" ? null : Number(match[3]);
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start !== expectedStart || end < start) {
    return null;
  }
  if (total === null || !Number.isSafeInteger(total) || total !== end + 1) return null;
  if (receivedByteLength !== end - start + 1) return null;
  return total;
}

/**
 * 大きな末尾差分は、本文を読む前に圧縮を許可した全文取得へ切り替える。
 * 圧縮率が未計測でも余裕を残すため、128KiB以上かつ全文の80%以上に限定する。
 * @param contentRange 差分応答のContent-Range。
 * @param expectedStart 保存済みDATの元バイト数。
 * @returns 要求位置から末尾まで続く大きな差分ならtrue。
 */
export function shouldRefetchCompressedDat(contentRange: string | null, expectedStart: number): boolean {
  const match = contentRange?.match(/^bytes ([0-9]+)-([0-9]+)\/([0-9]+)$/);
  if (!match) return false;
  const byteLength = Number(match[2]) - expectedStart + 1;
  const total = resolvePartialDatByteLength(contentRange, expectedStart, byteLength);
  return total !== null && byteLength >= 128 * 1024 && byteLength / total >= 0.8;
}
