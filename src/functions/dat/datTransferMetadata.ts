/** 同じAndroidプロセスが展開前に付加したDAT転送情報だけを参照する。 */
export function readDatTransferMetadata(headers: Headers, processToken: string | undefined) {
  if (!processToken || headers.get("x-ole-dat-transfer-token") !== processToken) return null;
  const contentEncoding = headers.get("x-ole-dat-transfer-encoding")?.trim().toLowerCase();
  if (!contentEncoding) return null;
  const length = headers.get("x-ole-dat-transfer-length");
  const parsedLength = length !== null && /^\d+$/.test(length) ? Number(length) : null;
  const contentLength =
    parsedLength !== null && Number.isSafeInteger(parsedLength) && parsedLength >= 0 ? parsedLength : null;
  const fromCache = headers.get("x-ole-dat-transfer-cache") === "1";
  return { contentEncoding, contentLength, fromCache };
}
