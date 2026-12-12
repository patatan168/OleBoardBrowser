import { getBoardDisplayName, getBoardUrlKey } from "../board/boardDisplay";
import type { Board } from "../board/fetchBoards";
import type { BoardPostIdentity } from "./postIdentityStorage";

export type BoardSetting = {
  board: Board;
  identity: BoardPostIdentity;
};

/** 名前・メール・お気に入り検索のいずれかを持つ板だけを設定済みとして扱う。 */
export function hasBoardSettings(identity: BoardPostIdentity): boolean {
  return identity.names.length > 0 || identity.mails.length > 0 || identity.favoriteSearches.length > 0;
}

/** 設定済みの板を、お気に入り順の上位グループと保存順のその他グループへ分ける。 */
export function groupBoardSettings(
  identities: readonly BoardPostIdentity[],
  boardOptions: readonly Board[],
  favoriteBoards: readonly Board[],
): { favoriteSettings: BoardSetting[]; otherSettings: BoardSetting[] } {
  const boardByKey = new Map(boardOptions.map((board) => [getBoardUrlKey(board.url), board]));
  const settingByKey = new Map<string, BoardSetting>();
  for (const identity of identities) {
    if (!hasBoardSettings(identity)) continue;
    const key = getBoardUrlKey(identity.boardUrl);
    if (settingByKey.has(key)) continue;
    const board = boardByKey.get(key) ?? {
      name: getBoardDisplayName(identity.boardUrl, boardOptions, identity.boardName),
      url: identity.boardUrl,
    };
    settingByKey.set(key, { board, identity });
  }

  const favoriteSettings = favoriteBoards.flatMap((favorite) => {
    const favoriteKey = getBoardUrlKey(favorite.url);
    const setting = settingByKey.get(favoriteKey);
    if (!setting) return [];
    settingByKey.delete(favoriteKey);
    return [setting];
  });
  return { favoriteSettings, otherSettings: [...settingByKey.values()] };
}

/** 設定済み板の名前・メール・検索件数を、一覧用の一行へ整形する。 */
export function formatBoardSettingSummary(identity: BoardPostIdentity): string {
  return `名前 ${identity.names.length}・メール ${identity.mails.length}・検索 ${identity.favoriteSearches.length}`;
}
