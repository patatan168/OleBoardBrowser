/** 掲示板から受け取るcharsetと、利用者が指定できる文字コード。 */
export const BOARD_ENCODINGS = ["Shift_JIS", "EUC-JP", "UTF-8", "ISO-2022-JP"] as const;
export type BoardEncoding = (typeof BOARD_ENCODINGS)[number];
export type EncodingHint = BoardEncoding | "auto";

/** Content-Typeのcharsetパラメーターだけを許可済みの名前へ正規化する。 */
export function getDeclaredEncoding(contentType: string | null): BoardEncoding | undefined {
  const label = contentType?.match(/(?:^|;)\s*charset\s*=\s*["']?([\w-]+)["']?\s*(?:;|$)/i)?.[1]?.toLowerCase();
  switch (label) {
    case "utf-8":
    case "utf8":
      return "UTF-8";
    case "shift-jis":
    case "shift_jis":
    case "sjis":
    case "windows-31j":
    case "ms932":
    case "cp932":
    case "ms_kanji":
    case "x-sjis":
      return "Shift_JIS";
    case "euc-jp":
    case "eucjp":
    case "x-euc-jp":
    case "ujis":
      return "EUC-JP";
    case "iso-2022-jp":
    case "csiso2022jp":
      return "ISO-2022-JP";
    default:
      return undefined;
  }
}

/** 日本語・ローマ字・カナへのJIS指示列を探す。 */
export function hasJisDesignation(bytes: Uint8Array) {
  for (let i = bytes.indexOf(0x1b); i >= 0; i = bytes.indexOf(0x1b, i + 1)) {
    const group = bytes[i + 1],
      code = bytes[i + 2];
    if ((group === 0x24 && (code === 0x40 || code === 0x42)) || (group === 0x28 && (code === 0x49 || code === 0x4a)))
      return true;
  }
  return false;
}

/** UTF-8の過長表現、サロゲート、上限超過、分断された末尾をバイトのまま検査する。 */
function isValidUtf8(bytes: Uint8Array): boolean {
  for (let i = 0; i < bytes.length; ) {
    const first = bytes[i++];
    if (first < 0x80) continue;
    if (first < 0xc2 || first > 0xf4) return false;
    const length = first < 0xe0 ? 1 : first < 0xf0 ? 2 : 3;
    if (i + length > bytes.length) return false;
    const second = bytes[i];
    if (
      (first === 0xe0 && second < 0xa0) ||
      (first === 0xed && second >= 0xa0) ||
      (first === 0xf0 && second < 0x90) ||
      (first === 0xf4 && second >= 0x90)
    )
      return false;
    const end = i + length;
    while (i < end) if ((bytes[i++] & 0xc0) !== 0x80) return false;
  }
  return true;
}

/** 本文の先頭にUTF-8のBOMがあるか調べる。 */
export function hasUtf8Bom(bytes: Uint8Array): boolean {
  return bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
}

/** BOM、明示指定、JIS指示列、UTF-8の妥当性の順で判定する。 */
export function resolveBoardEncoding(bytes: Uint8Array, hint: EncodingHint): BoardEncoding {
  if (hasUtf8Bom(bytes)) return "UTF-8";
  if (hint !== "auto") return hint;
  if (hasJisDesignation(bytes)) return "ISO-2022-JP";
  return isValidUtf8(bytes) ? "UTF-8" : "Shift_JIS";
}

/** 文字コードを特定できないASCIIだけの本文を、次の差分のUTF-8指定として保存しない。 */
export function canRememberEncoding(bytes: Uint8Array, hint: EncodingHint, encoding: BoardEncoding, text: string) {
  return hint !== "auto" || encoding !== "UTF-8" || hasUtf8Bom(bytes) || /[\u0080-\u{10ffff}]/u.test(text);
}
