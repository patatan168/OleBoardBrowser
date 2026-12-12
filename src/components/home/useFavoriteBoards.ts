/** お気に入り板の操作・保存順序・失敗時の復元を管理する。 */
import { useCallback, useEffect, useState } from "react";
import {
  loadFavoriteBoards,
  moveFavoriteBoard,
  removeFavoriteBoard,
  saveFavoriteBoards,
  toggleFavoriteBoard,
  updateFavoriteBoardNames,
} from "@/functions/board/favoriteBoards";
import type { Board } from "@/functions/board/fetchBoards";
import { createLoadedSettingsQueue } from "@/functions/common/loadedSettingsQueue";

type ReportError = (summary: string, detail: string) => void;

/** 一覧の即時更新と保存を担当し、画面遷移やエラー表示の方法は呼び出し元に委ねる。 */
export function useFavoriteBoards(reportError: ReportError) {
  const [favoriteBoards, setFavoriteBoards] = useState<Board[]>([]);
  const [favoriteBoardsQueue] = useState(() =>
    createLoadedSettingsQueue<Board[]>([], loadFavoriteBoards, saveFavoriteBoards, setFavoriteBoards),
  );

  useEffect(() => {
    let active = true;
    void favoriteBoardsQueue.reload().catch(() => {
      if (active)
        reportError(
          "お気に入り板を読み込めませんでした",
          "保存済みのお気に入りを読み込めるまで変更を保存しません。再操作で読み直した後、一覧を確認してもう一度操作してください。",
        );
    });
    return () => {
      active = false;
    };
  }, [favoriteBoardsQueue, reportError]);

  /** 変更がある場合だけ保存し、操作ごとのエラーメッセージを通知する。 */
  const updateFavorites = useCallback(
    async (next: Board[], message: string) => {
      if (next === favoriteBoardsQueue.getCurrent()) return;
      try {
        await favoriteBoardsQueue.update(next);
      } catch (reason) {
        reportError(message, reason instanceof Error ? reason.message : message);
        throw reason;
      }
    },
    [favoriteBoardsQueue, reportError],
  );

  /** 一覧からの登録切り替えは通知済みの保存エラーを呼び出し元へ伝播しない。 */
  const toggleBoardFavorite = useCallback(
    async (board: Board) => {
      await updateFavorites(
        toggleFavoriteBoard(favoriteBoardsQueue.getCurrent(), board),
        "お気に入りを保存できませんでした",
      ).catch(() => undefined);
    },
    [favoriteBoardsQueue, updateFavorites],
  );

  /** 設定画面からの並び替えを保存し、失敗は設定画面にも返す。 */
  const moveBoardFavorite = useCallback(
    (boardUrl: string, offset: -1 | 1) =>
      updateFavorites(
        moveFavoriteBoard(favoriteBoardsQueue.getCurrent(), boardUrl, offset),
        "お気に入りの順番を保存できませんでした",
      ),
    [favoriteBoardsQueue, updateFavorites],
  );

  /** 設定画面からの削除を保存し、失敗は設定画面にも返す。 */
  const deleteBoardFavorite = useCallback(
    (boardUrl: string) =>
      updateFavorites(
        removeFavoriteBoard(favoriteBoardsQueue.getCurrent(), boardUrl),
        "お気に入りを削除できませんでした",
      ),
    [favoriteBoardsQueue, updateFavorites],
  );

  /** 取得した正式名を反映する。補助的な更新なので保存失敗は一覧取得を失敗にしない。 */
  const refreshFavoriteBoardNames = useCallback(
    (boards: Board[]) => {
      const current = favoriteBoardsQueue.getCurrent();
      const next = updateFavoriteBoardNames(current, boards);
      if (next !== current) void favoriteBoardsQueue.update(next).catch(() => undefined);
    },
    [favoriteBoardsQueue],
  );

  return {
    favoriteBoards,
    favoriteBoardsQueue,
    toggleBoardFavorite,
    moveBoardFavorite,
    deleteBoardFavorite,
    refreshFavoriteBoardNames,
  };
}
