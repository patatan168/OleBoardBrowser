/** DATの列構成を識別し、通常形式からレスの各フィールドを取り出す。 */
export type StandardDatLineFields = {
  body: string;
  date: string;
  mail: string;
  name: string;
};

/** 番号欄の形式を判定する。0や先頭の0も含め、半角数字が1文字以上続く欄を受け付ける。 */
export function isNumberedResponseField(value: string) {
  if (value.length === 0) return false;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 0x30 || code > 0x39) return false;
  }
  return true;
}

/** DAT先頭の有効行から、したらばrawまたはまちBBS offlaw形式か判定する。 */
export function isNumberedDatText(datText: string) {
  let lineStart = 0;
  while (lineStart < datText.length) {
    const newlineIndex = datText.indexOf("\n", lineStart);
    const lineEnd = newlineIndex < 0 ? datText.length : newlineIndex;
    const line = datText.slice(lineStart, lineEnd);
    lineStart = newlineIndex < 0 ? datText.length : newlineIndex + 1;
    if (line.length === 0 || line === "\r" || line.trim().length === 0) continue;

    const parts = line.split("<>");
    if (!isNumberedResponseField(parts[0] ?? "")) return false;
    if (parts.length >= 7) return true;
    const date = parts[3] ?? "";
    return parts.length >= 5 && date.length >= 10 && /^\d{4}\/\d{2}\/\d{2}/.test(date);
  }
  return false;
}

/** 通常DATの先頭4列だけを抽出し、タイトル列など不要な分割結果を割り当てない。 */
export function splitStandardDatLine(line: string, firstSeparator: number): StandardDatLineFields {
  const mailStart = firstSeparator + 2;
  const secondSeparator = line.indexOf("<>", mailStart);
  const dateStart = secondSeparator + 2;
  const thirdSeparator = secondSeparator < 0 ? -1 : line.indexOf("<>", dateStart);
  const bodyStart = thirdSeparator + 2;
  const fourthSeparator = thirdSeparator < 0 ? -1 : line.indexOf("<>", bodyStart);
  if (secondSeparator < 0 || thirdSeparator < 0) {
    const parts = line.split("<>");
    return {
      body: parts[3] ?? "",
      date: parts[2] ?? "",
      mail: parts[1] ?? "",
      name: parts[0] ?? "",
    };
  }
  return {
    body: line.slice(bodyStart, fourthSeparator < 0 ? line.length : fourthSeparator),
    date: line.slice(dateStart, thirdSeparator),
    mail: line.slice(mailStart, secondSeparator),
    name: line.slice(0, firstSeparator),
  };
}
