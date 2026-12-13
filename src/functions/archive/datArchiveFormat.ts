import { Buffer } from "buffer";
import iconv from "iconv-lite";
import { type EncodingHint, resolveBoardEncoding } from "../common/boardEncoding.ts";
import { encodeLegacyText } from "../common/encodeLegacyText.ts";
import { decodeIso2022Jp, encodeIso2022Jp } from "../common/iso2022jp.ts";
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
export function decodeImportedDat(
  bytes: Uint8Array,
  hint: EncodingHint = "auto",
): { datText: string; encoding: DatTextEncoding } {
  let encoding = resolveBoardEncoding(bytes, hint);
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (encoding === "UTF-8") return { datText: buffer.toString("utf8").replace(/^\uFEFF/u, ""), encoding };
  if (encoding === "ISO-2022-JP") return { datText: decodeIso2022Jp(bytes), encoding };
  if (hint === "auto") {
    // 生の区切りは両方式ともASCII。通常DATでもEUCのかなが半角カナ列に化ける場合を見分ける。
    const sample = buffer.subarray(0, 16384);
    const sjis = iconv.decode(sample, "Shift_JIS"),
      euc = iconv.decode(sample, "EUC-JP");
    const first = getFirstArchiveDatLine(sjis).split("<>");
    const numbered = /^\d+$/.test(first[0]) && first.length >= 7;
    const errors = (text: string) => (text.match(/�/gu) ?? []).length;
    if (
      numbered ||
      errors(euc) < errors(sjis) ||
      (errors(euc) === errors(sjis) && /[ぁ-んァ-ヺ一-龯]/u.test(euc) && /[｡-ﾟ]{2,}/u.test(sjis))
    )
      encoding = "EUC-JP";
  }
  return { datText: iconv.decode(buffer, encoding), encoding };
}

/** DAT文字列を指定文字コードの出力バイト列へ変換する。 */
export function encodeDatText(datText: string, encoding: DatTextEncoding): Uint8Array {
  if (encoding === "UTF-8") return Buffer.from(datText, "utf8");
  if (encoding === "ISO-2022-JP") return encodeIso2022Jp(datText);
  return new Uint8Array(encodeLegacyText(datText, encoding));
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
