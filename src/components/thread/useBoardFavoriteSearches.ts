/** 板内横断検索とスレッド内検索を同じ板別設定へ接続する。 */
import { useCallback } from "react";
import { useFavoriteSearches } from "@/components/common/useFavoriteSearches";
import type { FavoriteResponseSearch } from "@/functions/common/favoriteSearch";
import {
  loadBoardFavoriteResponseSearches,
  setBoardFavoriteResponseSearch,
} from "@/functions/post/postIdentityStorage";

/** 検索欄が開いた期間だけ、閲覧中の板のお気に入りを読み込む。 */
export function useBoardFavoriteSearches({
  visible,
  boardUrl,
  boardName,
  query,
  orMode,
  regexMode,
  invalidQuery,
}: {
  visible: boolean;
  boardUrl: string;
  boardName: string;
  query: string;
  orMode: boolean;
  regexMode: boolean;
  invalidQuery: boolean;
}) {
  const load = useCallback(() => loadBoardFavoriteResponseSearches(boardUrl), [boardUrl]);
  const save = useCallback(
    (favorite: FavoriteResponseSearch, saved: boolean) =>
      setBoardFavoriteResponseSearch(boardUrl, boardName, favorite, saved),
    [boardName, boardUrl],
  );
  return useFavoriteSearches({ load: visible ? load : null, save, query, orMode, regexMode, invalidQuery });
}
