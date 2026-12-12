/** 表示順に依存せず、保存したレス番号に対応する行を選ぶ。 */

/**
 * 完全一致、次のレス番号、直前のレス番号の順で復帰先を探す。
 * @param items 通常表示またはツリー表示順のレス列。
 * @param responseNumber 復帰対象のレス番号。
 * @returns 表示上の位置。候補がなければ-1。同じ番号では最初の行を選ぶ。
 */
export function findResponseRestoreIndex(items: readonly { index: number }[], responseNumber: number): number {
  let nextIndex = -1;
  let nextNumber = Number.POSITIVE_INFINITY;
  let previousIndex = -1;
  let previousNumber = Number.NEGATIVE_INFINITY;
  for (let index = 0; index < items.length; index += 1) {
    const number = items[index].index;
    if (number === responseNumber) return index;
    if (number > responseNumber && number < nextNumber) {
      nextIndex = index;
      nextNumber = number;
    } else if (number < responseNumber && number > previousNumber) {
      previousIndex = index;
      previousNumber = number;
    }
  }
  return nextIndex >= 0 ? nextIndex : previousIndex;
}
