/** 5ch互換の閲覧・DAT・携帯向けURLから板とスレッド番号を取り出す。 */
export function getBbsThreadLocation(url: URL) {
  if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password) return null;
  if (url.hostname === "itest.5ch.io" && !url.port) {
    const mobile = url.pathname.match(
      /^\/([a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)\/test\/read\.cgi\/([^/]+)\/(\d+)(?:\/.*)?$/u,
    );
    if (mobile) {
      const [, server, board, threadKey] = mobile;
      return {
        boardUrl: `${url.protocol}//${server.toLowerCase()}.5ch.io/${board}/`,
        threadUrl: `${url.origin}/${server}/test/read.cgi/${board}/${threadKey}/`,
        threadKey,
      };
    }
  }
  const match =
    url.pathname.match(/^\/test\/read\.cgi\/([^/]+)\/(\d+)(?:\/.*)?$/u) ??
    url.pathname.match(/^\/([^/]+)\/dat\/(\d+)\.dat$/u);
  if (!match) return null;
  const [, board, threadKey] = match;
  return {
    boardUrl: `${url.origin}/${board}/`,
    threadUrl: `${url.origin}/test/read.cgi/${board}/${threadKey}/`,
    threadKey,
  };
}
