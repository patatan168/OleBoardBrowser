/** 返信ツリーの表示段をポップアップ内の距離に換算する。 */
import type { TreeResponse } from "@/functions/thread/createResponseTree";

/** 各レスの表示段に対応する字下げ幅（dp）を添える。 */
export function createPopupTreeRows(tree: readonly TreeResponse[]) {
  return tree.map((item) => ({ item, indent: (item.treeIndentLevel ?? 0) * 8 }));
}

export const POPUP_ROW_PADDING = 10;
export const POPUP_ROW_BORDER = 4;

/** Androidの親幅から本文の左右端をそれぞれ物理ピクセルに丸め、字下げ後の幅を求める。 */
export function getPopupBodyWidth(panelWidth: number, indent: number, density: number) {
  if (!Number.isFinite(panelWidth) || !Number.isFinite(density) || density <= 0) return undefined;
  const left = Math.round((indent + POPUP_ROW_BORDER + POPUP_ROW_PADDING) * density);
  const right = Math.round((panelWidth - POPUP_ROW_PADDING) * density);
  return right > left ? (right - left) / density : undefined;
}
