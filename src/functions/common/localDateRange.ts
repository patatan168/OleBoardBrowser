const DATE_INPUT_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** YYYY-MM-DDを端末のローカル日付の開始時刻へ変換する。 */
function parseLocalDateStart(value: string, label: string) {
  const match = DATE_INPUT_PATTERN.exec(value.trim());
  if (!match) throw new Error(`${label}をYYYY-MM-DD形式で入力してください`);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(0);
  date.setHours(0, 0, 0, 0);
  date.setFullYear(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    throw new Error(`${label}に正しい日付を入力してください`);
  }
  return date;
}

/** 指定したローカル日付範囲に時刻が含まれる項目だけを返す。 */
export function filterEntriesByLocalDateRange<T>(
  entries: readonly T[],
  getTimestamp: (entry: T) => number,
  fromInput: string,
  toInput: string,
): T[] {
  const fromValue = fromInput.trim();
  const toValue = toInput.trim();
  if (!fromValue && !toValue) throw new Error("開始日または終了日を入力してください");

  const fromDate = fromValue ? parseLocalDateStart(fromValue, "開始日") : undefined;
  const toDate = toValue ? parseLocalDateStart(toValue, "終了日") : undefined;
  if (fromDate && toDate && fromDate.getTime() > toDate.getTime()) {
    throw new Error("開始日は終了日以前にしてください");
  }

  const startAt = fromDate?.getTime() ?? Number.NEGATIVE_INFINITY;
  const endDateExclusive = toDate ? new Date(toDate) : undefined;
  if (endDateExclusive) {
    endDateExclusive.setDate(endDateExclusive.getDate() + 1);
    endDateExclusive.setHours(0, 0, 0, 0);
  }
  const endAtExclusive = endDateExclusive?.getTime() ?? Number.POSITIVE_INFINITY;
  return entries.filter((entry) => {
    const timestamp = getTimestamp(entry);
    return timestamp >= startAt && timestamp < endAtExclusive;
  });
}
