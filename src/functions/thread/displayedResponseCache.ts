/** 通常ツリーと直前の検索結果から、表示形状を変えずに再利用できるレスを探す。 */
import type { TreeResponse } from "./createResponseTree";

export type DisplayedResponseLookup = (index: number) => TreeResponse | undefined;

/**
 * 配列をそのまま参照し、欠番や並べ替えで番号と位置がずれたときだけ逆引きを作る。
 * 参照元は最後のツリーだけに限定し、過去の検索条件は保持しない。
 */
export function createDisplayedResponseLookup(rows: readonly TreeResponse[]): DisplayedResponseLookup {
  let byIndex: Map<number, TreeResponse> | undefined;
  return (index) => {
    const row = rows[index - 1];
    if (row?.index === index) return row;
    if (!byIndex) {
      byIndex = new Map();
      for (const item of rows) byIndex.set(item.index, item);
    }
    return byIndex.get(index);
  };
}
