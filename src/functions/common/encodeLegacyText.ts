import iconv from "iconv-lite";

type LegacyEncoding = "Shift_JIS" | "EUC-JP";

/** 指定文字コードで往復できない文字を、異体字セレクターも含めてコードポイントごとの数値参照にする。 */
export function toLegacyEncodingSafeText(value: string, encoding: LegacyEncoding): string {
  const replacements = new Map<string, string>();
  return value.replace(/\P{ASCII}/gu, (character) => {
    const cached = replacements.get(character);
    if (cached !== undefined) return cached;
    const decoded = iconv.decode(iconv.encode(character, encoding), encoding);
    const replacement = decoded === character ? character : `&#${character.codePointAt(0)};`;
    replacements.set(character, replacement);
    return replacement;
  });
}

/** 通常のDATは一括変換し、往復で文字が変わる場合だけ数値参照で補って再変換する。 */
export function encodeLegacyText(value: string, encoding: LegacyEncoding) {
  const bytes = iconv.encode(value, encoding);
  if (iconv.decode(bytes, encoding) === value) return bytes;
  return iconv.encode(toLegacyEncodingSafeText(value, encoding), encoding);
}
