/** まちBBSの板・スレッドURLと投稿フォームを組み立てる。 */
import type { BoardPostInput, BoardPostRequest } from "./boardPostForm";

const MACHI_HOST_PATTERN = /(?:^|\.)machi\.to$/iu;
const MACHI_MENU_PATHS = new Set(["bbsmenu.html", "bbsmenu.htm", "bbsmenu.json", "sp"]);

export type MachiBoardLocation = {
  boardId: string;
  origin: string;
  boardUrl: string;
  threadKey?: string;
};

export type MachiPostInput = BoardPostInput;

export type MachiPostRequest = BoardPostRequest;

/** まちBBSの板・閲覧・offlaw URLを正規化した板情報へ変換する。 */
export function getMachiBoardLocation(inputUrl: string | URL): MachiBoardLocation | null {
  try {
    const url = typeof inputUrl === "string" ? new URL(inputUrl) : inputUrl;
    if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password) return null;
    if (!MACHI_HOST_PATTERN.test(url.hostname)) return null;
    const threadMatch = url.pathname.match(/^\/bbs\/(?:read\.cgi\/|offlaw\.cgi\/2\/)([^/]+)\/(\d+)(?:\/.*)?$/iu);
    const boardMatch = url.pathname.match(/^\/([a-z0-9_-]+)\/?$/iu);
    const boardId = threadMatch?.[1] ?? boardMatch?.[1];
    if (!boardId || boardId === "bbs" || MACHI_MENU_PATHS.has(boardId.toLowerCase())) return null;
    const origin = `${url.protocol}//machi.to`;
    return {
      origin,
      boardId,
      boardUrl: `${origin}/${boardId}/`,
      ...(threadMatch ? { threadKey: threadMatch[2] } : {}),
    };
  } catch {
    return null;
  }
}

/** まちBBSの通常閲覧用スレッドURLを作る。 */
export function getMachiThreadUrl(location: MachiBoardLocation, threadKey: string) {
  return `${location.origin}/bbs/read.cgi/${location.boardId}/${threadKey}/`;
}

/** まちBBSのスレッドURLをofflaw.cgi/2のプレーンテキスト取得URLへ変換する。 */
export function getMachiOfflawUrl(threadUrl: string, range = "") {
  const location = getMachiBoardLocation(threadUrl);
  if (!location?.threadKey) return null;
  const suffix = range.replace(/^\/+|\/+$/gu, "");
  return `${location.origin}/bbs/offlaw.cgi/2/${location.boardId}/${location.threadKey}${suffix ? `/${suffix}` : ""}`;
}

export { parseCgiSubjectLine as parseMachiSubjectLine } from "./cgiSubjectLine.ts";

/** まちBBSの板・スレッド情報からwrite.cgi用フォームを組み立てる。 */
export function createMachiPostRequest(
  input: MachiPostInput,
  unixTime = Math.floor(Date.now() / 1000) - 10,
): MachiPostRequest | null {
  const board = getMachiBoardLocation(input.boardUrl);
  if (!board) return null;
  const thread = input.threadUrl ? getMachiBoardLocation(input.threadUrl) : null;
  if (input.threadUrl && (!thread?.threadKey || thread.boardId !== board.boardId)) {
    throw new Error("まちBBSの板とスレッドURLが一致しません");
  }

  const fields: Record<string, string> = {
    BBS: board.boardId,
    TIME: String(unixTime),
    NAME: input.name,
    MAIL: input.mail,
    MESSAGE: input.message,
    CC: "あ",
    submit: thread ? "書き込む" : "新規書き込み",
  };
  if (thread?.threadKey) fields.KEY = thread.threadKey;
  else fields.SUBJECT = input.subject ?? "";

  return {
    endpoint: `${board.origin}/bbs/write.cgi`,
    referer: thread?.threadKey ? getMachiThreadUrl(board, thread.threadKey) : board.boardUrl,
    fields,
  };
}
