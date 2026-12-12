/** 返信ツリーの表示段をポップアップ内の距離に換算する。 */
import type { TreeResponse } from "@/functions/thread/createResponseTree";

/** 各レスの表示段に対応する字下げ幅（dp）を添える。 */
export function createPopupTreeRows(tree: readonly TreeResponse[]) {
  return tree.map((item) => ({ item, indent: (item.treeIndentLevel ?? 0) * 8 }));
}
