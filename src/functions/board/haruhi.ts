/** はるひ板の認証先を照合し、公式投稿画面と投稿フォームを組み立てる。 */
import type { BoardPostInput, BoardPostRequest } from "./boardPostForm";

const HARUHI_HOSTS = new Set(["haruhix.com", "www.haruhix.com"]);

/** はるひ板の認証情報を渡せる、HTTPS・標準ポートの公式URLか確認する。 */
export function isTrustedHaruhiUrl(rawUrl: string) {
  try {
    const url = new URL(rawUrl);
    return url.protocol === "https:" && !url.username && !url.password && !url.port && HARUHI_HOSTS.has(url.hostname);
  } catch {
    return false;
  }
}

/** WebViewの通知元が、認証開始時と同じ公式オリジンか確認する。 */
export function isTrustedHaruhiAuthMessage(sourceUrl: string, authUrl: string) {
  return (
    isTrustedHaruhiUrl(sourceUrl) &&
    isTrustedHaruhiUrl(authUrl) &&
    new URL(sourceUrl).origin === new URL(authUrl).origin
  );
}

export type HaruhiPostRequest = BoardPostRequest & { authUrl: string };

/**
 * はるひ板が投稿受付後に返すリダイレクトか判定する。
 * @param status post-v2.phpのHTTPステータス。
 * @returns 実機で投稿成功時に確認した302だけtrue。
 */
export function isHaruhiPostAcceptedRedirect(status: number) {
  return status === 302;
}

/**
 * はるひ板の公式投稿画面URLを取得する。
 * @param boardUrl アプリが保持する板URL。
 * @param threadUrl 返信時の5ch互換スレッドURL。
 * @returns 認証Cookieと投稿を同じブラウザで扱える公式URL。対象外ならnull。
 */
export function getHaruhiOfficialPostUrl(boardUrl: string, threadUrl?: string): string | null {
  try {
    const board = new URL(boardUrl);
    if (!isTrustedHaruhiUrl(boardUrl)) return null;
    const boardId = board.pathname.split("/").filter(Boolean).at(-1);
    if (!boardId) return null;

    if (!threadUrl) {
      const createUrl = new URL("/test/createthread.php", board.origin);
      createUrl.searchParams.set("bbs", boardId);
      return createUrl.toString();
    }

    const thread = new URL(threadUrl);
    const match = thread.pathname.match(/^\/test\/read\.cgi\/([^/]+)\/(\d+)(?:\/.*)?$/u);
    if (!isTrustedHaruhiUrl(threadUrl) || thread.origin !== board.origin || !match || match[1] !== boardId) return null;
    return `${board.origin}/#${boardId}/${match[2]}/`;
  } catch {
    return null;
  }
}

/**
 * はるひ板のUTF-8投稿APIへ渡すリクエストを構築する。
 * @param input 板・スレッドURLとネイティブ投稿フォームの入力値。
 * @returns はるひ板の投稿情報。対象外または板不一致ならnull。
 */
export function createHaruhiPostRequest(input: BoardPostInput): HaruhiPostRequest | null {
  const referer = getHaruhiOfficialPostUrl(input.boardUrl, input.threadUrl);
  if (!referer) return null;

  const board = new URL(input.boardUrl);
  const boardId = board.pathname.split("/").filter(Boolean).at(-1);
  if (!boardId) return null;
  const threadId = input.threadUrl
    ? new URL(input.threadUrl).pathname.match(/^\/test\/read\.cgi\/[^/]+\/(\d+)(?:\/.*)?$/u)?.[1]
    : undefined;
  if (input.threadUrl && !threadId) return null;

  return {
    endpoint: new URL("/test/post-v2.php", board.origin).toString(),
    authUrl: new URL("/test/auth.php", board.origin).toString(),
    referer,
    fields: {
      name: input.name,
      mail: input.mail,
      comment: input.message,
      board: boardId,
      ...(threadId ? { thread: threadId } : { title: input.subject ?? "" }),
      submit: "新規投稿",
    },
  };
}
