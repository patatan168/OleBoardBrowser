/** お気に入り板の識別・並べ替えと端末への保存を管理する。 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { Board } from "@/functions/board/fetchBoards";
import { parseExternalHttpUrl } from "@/functions/common/externalUrlPolicy";
import { parseStoredSettingsJson } from "../common/parseStoredSettingsJson.ts";
import { createSerialTaskQueue } from "../common/serialTaskQueue.ts";
import { getBoardUrlKey } from "./boardDisplay.ts";

const FAVORITE_BOARDS_STORAGE_KEY = "favorite-boards-v1";
const FAVORITE_BOARDS_AS_TOP_STORAGE_KEY = "favorite-boards-as-top-v1";
const enqueueFavoriteBoards = createSerialTaskQueue();

export { getBoardUrlKey as getFavoriteBoardKey };

/** 指定した板がお気に入り一覧に含まれているか判定する。 */
export function isFavoriteBoard(favorites: readonly Board[], boardUrl: string) {
  const key = getBoardUrlKey(boardUrl);
  return favorites.some((item) => getBoardUrlKey(item.url) === key);
}

/** 指定した板のお気に入り登録状態を反転した新しい一覧を作る。 */
export function toggleFavoriteBoard(favorites: readonly Board[], board: Board): Board[] {
  const key = getBoardUrlKey(board.url);
  if (isFavoriteBoard(favorites, board.url)) {
    return favorites.filter((item) => getBoardUrlKey(item.url) !== key);
  }
  return [...favorites, { name: board.name, url: board.url }];
}

/**
 * 指定した板をお気に入り一覧から取り除く。
 * @param favorites 現在のお気に入り板一覧。
 * @param boardUrl 削除対象の板URL。
 * @returns 削除後の一覧。対象がない場合は元の配列。
 */
export function removeFavoriteBoard(favorites: Board[], boardUrl: string): Board[] {
  const boardKey = getBoardUrlKey(boardUrl);
  if (!favorites.some((item) => getBoardUrlKey(item.url) === boardKey)) return favorites;
  return favorites.filter((item) => getBoardUrlKey(item.url) !== boardKey);
}

/**
 * 指定したお気に入り板を一つ上または下へ移動する。
 * @param favorites 現在のお気に入り板一覧。
 * @param boardUrl 移動対象の板URL。
 * @param offset 移動方向。上は-1、下は1。
 * @returns 移動後の一覧。移動できない場合は元の配列。
 */
export function moveFavoriteBoard(favorites: Board[], boardUrl: string, offset: -1 | 1): Board[] {
  const boardKey = getBoardUrlKey(boardUrl);
  const sourceIndex = favorites.findIndex((item) => getBoardUrlKey(item.url) === boardKey);
  const targetIndex = sourceIndex + offset;
  if (sourceIndex < 0 || targetIndex < 0 || targetIndex >= favorites.length) return favorites;

  const nextFavorites = [...favorites];
  [nextFavorites[sourceIndex], nextFavorites[targetIndex]] = [nextFavorites[targetIndex], nextFavorites[sourceIndex]];
  return nextFavorites;
}

/**
 * 取得し直した板一覧の正式名を、同じURLのお気に入りへ反映する。
 * @param favorites 現在のお気に入り板。
 * @param boards 正式名を含む最新の板一覧。
 * @returns 名前が更新されたお気に入り板一覧。変更がなければ元の配列。
 */
export function updateFavoriteBoardNames(favorites: Board[], boards: readonly Board[]): Board[] {
  const boardByUrl = new Map(boards.map((board) => [getBoardUrlKey(board.url), board]));
  let changed = false;
  const nextFavorites = favorites.map((favorite) => {
    const latest = boardByUrl.get(getBoardUrlKey(favorite.url));
    if (!latest || latest.name === favorite.name) return favorite;
    changed = true;
    return { ...favorite, name: latest.name };
  });
  return changed ? nextFavorites : favorites;
}

/** 先行する保存の確定後に一覧を読み込む。JSON全体の破損はエラーにし、配列内の無効な項目は除外する。 */
export function loadFavoriteBoards(): Promise<Board[]> {
  return enqueueFavoriteBoards(async () => {
    const value = await AsyncStorage.getItem(FAVORITE_BOARDS_STORAGE_KEY);
    if (value === null) return [];
    const parsed = parseStoredSettingsJson(value, "array", "お気に入り板") as unknown[];
    const boards = new Map<string, Board>();
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const { name, url } = item as Partial<Board>;
      const trimmedName = typeof name === "string" ? name.trim() : "";
      if (trimmedName && typeof url === "string" && parseExternalHttpUrl(url)) {
        boards.set(getBoardUrlKey(url), { name: trimmedName, url });
      }
    }
    return [...boards.values()];
  });
}

/** お気に入り板一覧を読込・保存の受付順に置き換える。バックアップ復元にも使う。 */
export async function saveFavoriteBoards(favorites: readonly Board[]) {
  const value = JSON.stringify(favorites);
  return enqueueFavoriteBoards(() => AsyncStorage.setItem(FAVORITE_BOARDS_STORAGE_KEY, value));
}

/** お気に入り板をアプリのTOPにする設定を読み込む。 */
export async function loadFavoriteBoardsAsTop() {
  return (await AsyncStorage.getItem(FAVORITE_BOARDS_AS_TOP_STORAGE_KEY)) === "true";
}

/** お気に入り板をアプリのTOPにする設定を保存する。 */
export async function saveFavoriteBoardsAsTop(enabled: boolean) {
  await AsyncStorage.setItem(FAVORITE_BOARDS_AS_TOP_STORAGE_KEY, String(enabled));
}
