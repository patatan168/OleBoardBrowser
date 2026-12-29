/** 板とカテゴリを、表示順とキーを保持した一覧行へ変換する。 */
import { getBoardUrlKey } from "./boardDisplay.ts";
import type { Board, BoardCategory } from "./fetchBoards";

export type BoardListItem =
  { type: "category"; key: string; name: string } | { type: "board"; key: string; boardKey: string; board: Board };

/** 取得時の板・カテゴリの順序と重複を保持する一覧キーを作る。 */
export function createBoardListItems(categories: readonly BoardCategory[]): BoardListItem[] {
  const items: BoardListItem[] = [];
  const categoryOccurrences = new Map<string, number>();
  for (const category of categories) {
    const occurrence = categoryOccurrences.get(category.name) ?? 0;
    categoryOccurrences.set(category.name, occurrence + 1);
    const categoryKey = `${category.name}:${occurrence}`;
    if (category.boards.length === 0) continue;
    items.push({ type: "category", key: `category:${categoryKey}`, name: category.name });
    const boardOccurrences = new Map<string, number>();
    for (const item of category.boards) {
      const boardUrlKey = getBoardUrlKey(item.url);
      const boardOccurrence = boardOccurrences.get(boardUrlKey) ?? 0;
      boardOccurrences.set(boardUrlKey, boardOccurrence + 1);
      items.push({
        type: "board",
        key: `board:${categoryKey}:${boardUrlKey}:${boardOccurrence}`,
        boardKey: boardUrlKey,
        board: item,
      });
    }
  }
  return items;
}

/** 一致する板とその見出しを元のキーと順序のまま残す。 */
export function filterBoardListItems(items: BoardListItem[], matches: (name: string) => boolean): BoardListItem[] {
  const result: BoardListItem[] = [];
  let heading: BoardListItem | undefined;
  for (const item of items) {
    if (item.type === "category") {
      heading = item;
    } else if (matches(item.board.name)) {
      if (heading) result.push(heading);
      heading = undefined;
      result.push(item);
    }
  }
  return result.length === items.length ? items : result;
}

/** ボタンの表示判定は2個目の見出しで打ち切り、リンクはメニューを開く時に作る。 */
export function hasMultipleBoardCategories(items: readonly BoardListItem[]): boolean {
  let found = false;
  for (const item of items) {
    if (item.type !== "category") continue;
    if (found) return true;
    found = true;
  }
  return false;
}

export type BoardCategoryLink = { key: string; name: string; index: number; count: number };

/** 表示中の板だけを数え、同名カテゴリも元の見出しキーで区別する。 */
export function getBoardCategoryLinks(items: readonly BoardListItem[]): BoardCategoryLink[] {
  const links: BoardCategoryLink[] = [];
  for (let index = 0; index < items.length; index++) {
    const item = items[index];
    if (item.type === "category") links.push({ key: item.key, name: item.name, index, count: 0 });
    else if (links.length) links[links.length - 1].count++;
  }
  return links.length > 1 ? links : [];
}
