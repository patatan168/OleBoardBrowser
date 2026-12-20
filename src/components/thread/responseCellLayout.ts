/** レスの実描画と高さ推定で共有するセル寸法と識別キーを提供する。 */
import type { TreeResponse } from "@/functions/thread/createResponseTree";

const TREE_INDENT_WIDTH = 10;
/** 既読線の実測前にセルへ加算する高さ（dp）。 */
export const READ_MARKER_ESTIMATED_HEIGHT = 36;
const RESPONSE_SHELL_BORDER_WIDTH = 4;

/** 一覧の描画と高さ推定で、表示段に対応する字下げ幅（dp）を共有する。 */
export function getResponseTreeIndent(item: TreeResponse): number {
  return (item.treeIndentLevel ?? 0) * TREE_INDENT_WIDTH;
}

/**
 * レスの外枠と余白を除き、実際に本文を折り返す幅を求める。
 * @param viewportWidth 一覧の表示幅（dp）。
 * @param treeIndent ツリーの表示段に応じた字下げ幅（dp）。
 * @param horizontalPadding 左右それぞれの本文余白（dp）。
 * @returns 本文幅（dp）。レイアウト確定前でも1以上を返す。
 */
export function getResponseContentWidth(viewportWidth: number, treeIndent: number, horizontalPadding: number) {
  return Math.max(1, viewportWidth - RESPONSE_SHELL_BORDER_WIDTH - horizontalPadding * 2 - treeIndent);
}

/**
 * レスの通し番号を仮想リストの安定したキーへ変換する。
 *
 * @param item - キーを取得するレス。
 * @returns 文字列化したレス番号。
 */
export const keyExtractor = (item: TreeResponse) => String(item.index);

/**
 * ヘッダーの長押し領域をレスの左右・上端まで広げ、文字の位置と強調色の範囲を維持する。
 * @param horizontalPadding レス左右の余白（dp）。
 * @param topPadding 区切り線からヘッダーまでの余白（dp）。
 * @returns 操作領域のレイアウトと、その内側に描く強調色の位置。
 */
export function getResponseHeaderInsets(horizontalPadding: number, topPadding: number) {
  const horizontal = Math.max(6, horizontalPadding);
  const top = Math.max(4, topPadding);
  return {
    row: {
      marginHorizontal: -horizontal,
      paddingHorizontal: horizontal,
      marginTop: -top,
      paddingTop: top,
      paddingBottom: 4,
    },
    highlight: { left: horizontal - 6, right: horizontal - 6, top: top - 4, bottom: 0 },
  };
}
