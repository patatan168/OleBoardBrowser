/** 絞り込みで表示要素が変わらない場合に、派生モデルの不要な再生成を防ぐ。 */

/**
 * 要素の除外がなければ入力配列をそのまま返し、除外時だけ新しい配列を作る。
 * @param items 変更しない入力配列。
 * @param predicate 各要素を残すか判定する処理。入力配列は変更しない。
 * @returns 入力順を維持した要素列。疎な配列の欠落要素は読み飛ばす。
 */
export function filterArrayPreservingIdentity<T>(items: T[], predicate: (item: T) => boolean): T[] {
  let result: T[] | null = null;
  const length = items.length;
  for (let index = 0; index < length; index++) {
    if (index in items && predicate(items[index])) {
      result?.push(items[index]);
    } else {
      result ??= items.slice(0, index);
    }
  }
  return result ?? items;
}
