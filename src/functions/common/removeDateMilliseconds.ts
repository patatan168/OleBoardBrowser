/**
 * 掲示板の日付文字列から時刻のミリ秒部分を取り除く。
 * @param dateField 日付フィールド。
 * @returns ミリ秒を除去した日付文字列。
 */
export function removeDateMilliseconds(dateField: string): string {
  const dotIndex = dateField.indexOf(".");
  if (
    dotIndex >= 8 &&
    dateField.charCodeAt(dotIndex - 3) === 0x3a &&
    dateField.charCodeAt(dotIndex - 6) === 0x3a &&
    isAsciiDigitAt(dateField, dotIndex - 8) &&
    isAsciiDigitAt(dateField, dotIndex - 7) &&
    isAsciiDigitAt(dateField, dotIndex - 5) &&
    isAsciiDigitAt(dateField, dotIndex - 4) &&
    isAsciiDigitAt(dateField, dotIndex - 2) &&
    isAsciiDigitAt(dateField, dotIndex - 1)
  ) {
    let endIndex = dotIndex + 1;
    while (endIndex < dateField.length) {
      const code = dateField.charCodeAt(endIndex);
      if (code < 0x30 || code > 0x39) break;
      endIndex += 1;
    }
    if (endIndex > dotIndex + 1) return dateField.slice(0, dotIndex) + dateField.slice(endIndex);
  }
  return dateField.replace(/(\d{2}:\d{2}:\d{2})\.\d+/, "$1");
}

/** 指定位置がASCII数字か判定する。 */
function isAsciiDigitAt(value: string, index: number) {
  const code = value.charCodeAt(index);
  return code >= 0x30 && code <= 0x39;
}
