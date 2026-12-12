export type MachiOfflawResponse = {
  index: number;
  name: string;
  mail: string;
  date: string;
  body: string;
};

/**
 * まちBBSのofflaw.cgi一行を固有のレス項目へ分解する。
 * @param line Shift_JISから変換済みのofflaw.cgi一行。
 * @param splitParts 呼び出し元で分割済みの場合に再利用するフィールド列。
 * @returns 有効な5フィールド行。通常DATなどの場合はnull。
 */
export function parseMachiOfflawLine(line: string, splitParts?: readonly string[]): MachiOfflawResponse | null {
  const parts = splitParts ?? line.split("<>");
  if (parts.length < 5 || !/^\d+$/u.test(parts[0] ?? "") || !/^\d{4}\/\d{2}\/\d{2}/u.test(parts[3] ?? "")) {
    return null;
  }

  return {
    index: Number(parts[0]),
    name: parts[1] ?? "",
    mail: parts[2] ?? "",
    date: parts[3] ?? "",
    body: parts[4] ?? "",
  };
}
