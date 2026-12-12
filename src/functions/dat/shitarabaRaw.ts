export type ShitarabaRawResponse = {
  index: number;
  name: string;
  mail: string;
  date: string;
  body: string;
  id: string;
};

/**
 * rawmode.cgiの一行をしたらば固有のレス項目へ分解する。
 * @param line EUC-JPから変換済みのrawmode.cgi一行。
 * @param splitParts 呼び出し元で分割済みの場合に再利用するフィールド列。
 * @returns 有効な7フィールド行。通常DATなどの場合はnull。
 */
export function parseShitarabaRawLine(line: string, splitParts?: readonly string[]): ShitarabaRawResponse | null {
  const parts = splitParts ?? line.split("<>");
  if (parts.length < 7 || !/^\d+$/u.test(parts[0] ?? "")) return null;
  return {
    index: Number(parts[0]),
    name: parts[1] ?? "",
    mail: parts[2] ?? "",
    date: parts[3] ?? "",
    body: parts[4] ?? "",
    id: parts[6] ?? "",
  };
}
