/** オープン2chの板・スレッドURLと投稿フォームを組み立てる。 */
import type { BoardPostInput, BoardPostRequest } from "./boardPostForm";

const OPEN_2CH_HOST_PATTERN = /(?:^|\.)open2ch\.net$/iu;
const OPEN_2CH_MENU_HOST = "menu.open2ch.net";
const OPEN_2CH_MENU_PATHS = new Set(["bbsmenu.html", "bbsmenu.htm", "bbsmenu.json"]);

export type Open2chBoardLocation = {
  boardId: string;
  boardUrl: string;
  threadKey?: string;
};

export type Open2chPostRequest = BoardPostRequest;

/** オープン2chの板・スレッド・DAT URLから板情報を取得する。 */
export function getOpen2chBoardLocation(inputUrl: string): Open2chBoardLocation | null {
  try {
    const url = new URL(inputUrl);
    if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password) return null;
    if (!OPEN_2CH_HOST_PATTERN.test(url.hostname)) return null;
    if (url.hostname.toLowerCase() === OPEN_2CH_MENU_HOST) return null;
    const threadMatch = url.pathname.match(/^\/test\/read\.cgi\/([^/]+)\/(\d+)(?:\/.*)?$/u);
    const datMatch = url.pathname.match(/^\/([^/]+)\/dat\/(\d+)\.dat$/u);
    const boardMatch = url.pathname.match(/^\/([a-z0-9_-]+)\/?$/iu);
    const match = threadMatch ?? datMatch;
    const boardId = match?.[1] ?? boardMatch?.[1];
    if (!boardId || boardId === "test" || OPEN_2CH_MENU_PATHS.has(boardId.toLowerCase())) return null;
    return {
      boardId,
      boardUrl: `${url.origin}/${boardId}/`,
      ...(match ? { threadKey: match[2] } : {}),
    };
  } catch {
    return null;
  }
}

/** オープン2chのbbs.cgi投稿フォームを、板とスレッドの整合性を確認して組み立てる。 */
export function createOpen2chPostRequest(
  input: BoardPostInput,
  unixTime = Math.floor(Date.now() / 1000) - 10,
): Open2chPostRequest | null {
  const board = getOpen2chBoardLocation(input.boardUrl);
  if (!board) return null;
  const thread = input.threadUrl ? getOpen2chBoardLocation(input.threadUrl) : null;
  if (input.threadUrl && (!thread?.threadKey || thread.boardUrl !== board.boardUrl)) {
    throw new Error("オープン2chの板とスレッドURLが一致しません");
  }

  return {
    endpoint: `${new URL(board.boardUrl).origin}/test/bbs.cgi?guid=ON`,
    referer: thread?.threadKey
      ? `${new URL(board.boardUrl).origin}/test/read.cgi/${board.boardId}/${thread.threadKey}/`
      : board.boardUrl,
    fields: {
      bbs: board.boardId,
      FROM: input.name,
      mail: input.mail,
      MESSAGE: input.message,
      ...(thread?.threadKey ? { key: thread.threadKey } : { subject: input.subject ?? "" }),
      submit: thread ? "書き込む" : "新規スレッド作成",
      time: String(unixTime),
    },
  };
}
