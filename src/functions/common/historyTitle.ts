/** メモ帳とアップロード履歴の任意タイトルを、空白を整えて最大120コードポイントに収める。 */
export function normalizeHistoryTitle(value: string): string | undefined {
  const text = Array.from(value, (character) => {
    const code = character.charCodeAt(0);
    return code < 32 || code === 127 ? " " : character;
  }).join("");
  const normalized = text.replace(/\s+/gu, " ").trim();
  return normalized ? Array.from(normalized).slice(0, 120).join("") : undefined;
}
