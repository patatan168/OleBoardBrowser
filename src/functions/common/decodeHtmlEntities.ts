/**
 * 数値参照の文字コードをUnicode文字へ変換する。
 * @param hex 16進数表記の文字コード。
 * @param decimal 10進数表記の文字コード。
 * @returns 変換した文字。不正な値の場合は代替文字。
 */
function toCodePoint(hex: string | undefined, decimal: string | undefined) {
  const codePoint = Number.parseInt(hex ?? decimal ?? "", hex ? 16 : 10);
  if (!Number.isInteger(codePoint) || codePoint < 0 || codePoint > 0x10ffff) return "�";

  try {
    return String.fromCodePoint(codePoint);
  } catch {
    return "�";
  }
}

/**
 * 掲示板データ内の名前付き・10進・16進HTML文字参照をUnicode文字へ戻す。
 * @param value 文字参照を含む文字列。
 * @returns 文字参照をデコードした文字列。
 */
export function decodeHtmlEntities(value: string) {
  if (!value.includes("&")) return value;

  return value
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&apos;|&#39;/gi, "'")
    .replace(/&nbsp;/gi, "\u00a0")
    .replace(/&#(?:x([0-9a-f]+)|(\d+));?/gi, (_, hex: string | undefined, decimal: string | undefined) =>
      toCodePoint(hex, decimal),
    );
}
