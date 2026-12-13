import type { BoardEncoding } from "../common/boardEncoding.ts";

const observed = new Map<string, BoardEncoding>();

/** subject.txtの文字コードを同じ板の一般投稿で使えるよう保持する。 */
export function rememberBoardPostEncoding(subjectUrl: string, encoding: BoardEncoding) {
  const key = new URL(".", subjectUrl).href;
  observed.delete(key);
  observed.set(key, encoding);
  if (observed.size > 256) {
    const oldest = observed.keys().next().value;
    if (oldest) observed.delete(oldest);
  }
}

/** 読み込んだ板の文字コードを返す。初回の一般CGIはShift_JISを使う。 */
export function getBoardPostEncoding(boardUrl: URL): BoardEncoding {
  return observed.get(`${boardUrl.origin}${boardUrl.pathname.replace(/\/?$/, "/")}`) ?? "Shift_JIS";
}
