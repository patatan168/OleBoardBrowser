import { Buffer } from "buffer";
import iconv from "iconv-lite";
import type { DatTextEncoding } from "./threadArchiveTypes";

/** 空文字の行を飛ばし、従来のLF・CRLF区切りでDATの先頭行だけを読む。 */
export function getFirstArchiveDatLine(datText: string): string {
  let start = 0;
  while (start < datText.length) {
    const newline = datText.indexOf("\n", start);
    if (newline < 0) return datText.slice(start);
    const end = newline > start && datText.charCodeAt(newline - 1) === 13 ? newline - 1 : newline;
    if (end > start) return datText.slice(start, end);
    start = newline + 1;
  }
  return "";
}

/** DATバイト列の文字コードを判定してJavaScript文字列へ変換する。 */
export function decodeImportedDat(bytes: Uint8Array): { datText: string; encoding: DatTextEncoding } {
  try {
    return { datText: new TextDecoder("utf-8", { fatal: true }).decode(bytes), encoding: "UTF-8" };
  } catch {
    const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    // 先頭の空行を飛ばし、判定に使う1行だけを仮変換する。
    let start = 0;
    while (buffer[start] === 10 || (buffer[start] === 13 && buffer[start + 1] === 10)) {
      start += buffer[start] === 10 ? 1 : 2;
    }
    const newline = buffer.indexOf(10, start);
    const firstLine = buffer.subarray(start, newline < 0 ? buffer.length : newline);
    const parts = iconv.decode(firstLine, "Shift_JIS").split("<>");
    const encoding = /^\d+$/u.test(parts[0] ?? "") && parts.length >= 7 ? "EUC-JP" : "Shift_JIS";
    return { datText: iconv.decode(buffer, encoding), encoding };
  }
}

/** DAT文字列を指定文字コードの出力バイト列へ変換する。 */
export function encodeDatText(datText: string, encoding: DatTextEncoding): Uint8Array {
  if (encoding === "UTF-8") return new TextEncoder().encode(datText);
  return new Uint8Array(iconv.encode(datText, encoding));
}

/** 標準DATまたはしたらばrawmodeの構造を検証し、空行を除いたレス数を返す。 */
export function validateAndCountDatResponses(datText: string) {
  // trim()と同じ空白を行頭だけで調べ、DAT本文の行配列を作らない。
  const hasContent = /[^\S\n]*\S/uy;
  let count = 0;
  let start = 0;
  while (start < datText.length) {
    const newline = datText.indexOf("\n", start);
    hasContent.lastIndex = start;
    if (hasContent.test(datText)) {
      if (count === 0) {
        const firstLine = datText.slice(start, newline < 0 ? undefined : newline);
        const parts = firstLine.replace(/\r$/u, "").split("<>");
        const supported = /^\d+$/u.test(parts[0] ?? "") ? parts.length >= 7 : parts.length >= 5;
        if (!supported) throw new Error("対応しているDAT形式ではありません");
      }
      count += 1;
    }
    if (newline < 0) break;
    start = newline + 1;
  }
  if (count === 0) throw new Error("レスを含むDATファイルとして解析できませんでした");
  return count;
}
