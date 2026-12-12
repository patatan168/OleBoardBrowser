import { filterEntriesByLocalDateRange } from "../common/localDateRange.ts";

type DatedUploadHistoryEntry = Readonly<{ uploadedAt: number }>;

/**
 * アップロード日時が指定したローカル日付範囲内にある履歴を返す。
 * @param entries 判定対象の履歴。
 * @param fromInput 開始日。空欄なら下限なし。
 * @param toInput 終了日。空欄なら上限なし。
 * @returns 開始日と終了日の両端を含む履歴。
 * @throws 日付形式が不正、両方空欄、または開始日が終了日より後の場合。
 */
export function filterUploadHistoryEntriesByDateRange<T extends DatedUploadHistoryEntry>(
  entries: readonly T[],
  fromInput: string,
  toInput: string,
) {
  return filterEntriesByLocalDateRange(entries, (entry) => entry.uploadedAt, fromInput, toInput);
}
