/** 板URLの比較、板候補の統合、表示名の補完を扱う。 */
import type { Board } from "@/functions/board/fetchBoards";

type BoardOption = { url: string; name?: string };

/** 板URLを末尾スラッシュの違いに影響されない比較キーへ変換する。 */
export function getBoardUrlKey(boardUrl: string): string {
  return boardUrl.trim().replace(/\/+$/, "");
}

/** 正式名が未取得の板URLから、URL自体を見せない短い代替名を作る。 */
export function getBoardFallbackName(boardUrl: string): string {
  try {
    const url = new URL(boardUrl);
    const pathName = url.pathname.split("/").filter(Boolean).at(-1);
    return decodeURIComponent(pathName ?? url.hostname.replace(/^www\./i, ""));
  } catch {
    return "名称不明の板";
  }
}

/** 既知の板一覧からURLに対応する表示名を返し、未取得時は短い代替名へ戻す。 */
export function getBoardDisplayName(boardUrl: string, boards: readonly Board[], storedName?: string): string {
  const boardKey = getBoardUrlKey(boardUrl);
  const knownName = boards.find((board) => getBoardUrlKey(board.url) === boardKey)?.name.trim();
  return knownName || storedName?.trim() || getBoardFallbackName(boardUrl);
}

/** 板候補を先勝ちで統合し、正規化したURLから引ける索引を作る。採用された候補の名前だけを補完する。 */
export function indexBoardOptions(...groups: ReadonlyArray<readonly BoardOption[]>): Map<string, Board> {
  const options = new Map<string, Board>();
  for (const group of groups) {
    for (const board of group) {
      const key = getBoardUrlKey(board.url);
      if (!key || options.has(key)) continue;
      options.set(key, { name: board.name?.trim() || getBoardFallbackName(board.url), url: board.url });
    }
  }
  return options;
}

/** 複数の板一覧を先勝ちで結合し、最初に出現した順で返す。 */
export function mergeBoardOptions(...groups: ReadonlyArray<readonly BoardOption[]>): Board[] {
  return [...indexBoardOptions(...groups).values()];
}

/** 一覧行の表示名を板候補の索引から取得し、未登録の板は保存名またはURL由来の短い名前で補う。 */
export function getIndexedBoardDisplayName(
  boardUrl: string,
  boardByKey: ReadonlyMap<string, Board>,
  storedName?: string,
): string {
  return boardByKey.get(getBoardUrlKey(boardUrl))?.name || storedName?.trim() || getBoardFallbackName(boardUrl);
}
