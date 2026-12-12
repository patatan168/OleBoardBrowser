import type { Board } from "@/functions/board/fetchBoards";

/**
 * 板名とURLを、共有しやすい二行のテキストへ整形する。
 * @param board コピー対象の板。
 * @returns 一行目が板名、二行目が板URLのテキスト。
 */
export function formatBoardForClipboard(board: Pick<Board, "name" | "url">) {
  return `${board.name}\n${board.url}`;
}
