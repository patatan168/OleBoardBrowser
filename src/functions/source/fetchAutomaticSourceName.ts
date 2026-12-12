/** 掲示板全体のタイトルと直接登録する板名を区別し、登録用の表示名を取得する。 */
import { normalizeHttpBoardUrl, readPreferredBoardUrl } from "@/functions/board/boardUrl";
import { fetchBoards } from "@/functions/board/fetchBoards";
import { decodeHtmlEntities } from "@/functions/common/decodeHtmlEntities";
import { fetchText } from "@/functions/common/fetchText";

/** クエリ・フラグメント・末尾スラッシュを除き、直接指定された板URLを比較する。 */
function boardLocation(rawUrl: string): string {
  const url = new URL(normalizeHttpBoardUrl(rawUrl));
  return `${url.host}${url.pathname.replace(/\/+$/, "")}`;
}

/**
 * 掲示板URLから登録一覧に使う表示名を取得する。
 * 板URLの直接指定では正式な板名、サイトやBBSMENUの指定ではサイトのHTMLタイトルを使う。
 * @param menuUrl トップページ、BBSMENU、または板URL。
 * @param signal 取得を中断するシグナル。
 * @returns 登録タイトル。サイトタイトルを取得できない場合はホスト名。
 * @throws 板一覧を取得できない場合、または取得を中断した場合。
 */
export async function fetchAutomaticSourceName(menuUrl: string, signal?: AbortSignal): Promise<string> {
  const url = new URL(normalizeHttpBoardUrl(menuUrl));
  const categories = await fetchBoards(url.toString(), signal);
  const directBoard = categories
    .flatMap((category) => category.boards)
    .find((board) => boardLocation(board.url) === boardLocation(url.toString()));
  if (directBoard) return directBoard.name;

  const titleUrl = /\/bbsmenu\.(?:json|html?)$/i.test(url.pathname) ? new URL("./", url) : url;
  if (!titleUrl.pathname.endsWith("/")) titleUrl.pathname += "/";
  titleUrl.search = "";
  titleUrl.hash = "";
  try {
    const html = (await readPreferredBoardUrl(titleUrl.toString(), fetchText, signal)).value;
    const title = html.match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i)?.[1];
    const name = title ? decodeHtmlEntities(title).replace(/\s+/g, " ").trim() : "";
    if (name) return name;
  } catch (error) {
    if (signal?.aborted) throw error;
    // 板一覧は確認済みなので、HTMLを取得できなくてもホスト名で登録を続ける。
  }
  return url.hostname.replace(/^www\./i, "");
}
