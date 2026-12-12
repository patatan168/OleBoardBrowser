/** したらばの板・スレッドURLと投稿フォームを組み立てる。 */
import type { BoardPostInput, BoardPostRequest } from "./boardPostForm";

const SHITARABA_HOSTS = new Set(["jbbs.shitaraba.net", "jbbs.livedoor.jp"]);

export type ShitarabaBoardLocation = {
  category: string;
  boardId: string;
  origin: string;
  boardUrl: string;
};

export type ShitarabaPostRequest = BoardPostRequest;

export type ShitarabaPostInput = BoardPostInput;

/**
 * したらばの板・スレッドURLからカテゴリと板番号を取得する。
 * @param inputUrl したらばの板、スレッド、スマートフォン版板URL。
 * @returns 正規化した板情報。したらばURLでない場合はnull。
 */
export function getShitarabaBoardLocation(inputUrl: string): ShitarabaBoardLocation | null {
  try {
    const url = new URL(inputUrl);
    if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password) return null;
    if (!SHITARABA_HOSTS.has(url.hostname.toLowerCase())) return null;
    const match =
      url.pathname.match(/^\/([^/]+)\/(\d+)\/?$/u) ??
      url.pathname.match(/^\/bbs\/(?:read|rawmode)\.cgi\/([^/]+)\/(\d+)(?:\/.*)?$/u) ??
      url.pathname.match(/^\/bbs\/subject\.cgi\/([^/]+)\/(\d+)\/?$/u);
    if (!match) return null;
    const [, category, boardId] = match;
    const origin = `${url.protocol}//jbbs.shitaraba.net`;
    return {
      origin,
      category,
      boardId,
      boardUrl: `${origin}/${category}/${boardId}/`,
    };
  } catch {
    return null;
  }
}

/** したらば板の設定API URLを作る。 */
export function getShitarabaSettingUrl(location: ShitarabaBoardLocation) {
  return `${location.origin}/bbs/api/setting.cgi/${location.category}/${location.boardId}/`;
}

/** したらばのスレッド閲覧URLを作る。 */
export function getShitarabaThreadUrl(location: ShitarabaBoardLocation, threadKey: string) {
  return `${location.origin}/bbs/read.cgi/${location.category}/${location.boardId}/${threadKey}/`;
}

/** したらばのスレッドURLから投稿用のスレッドキーを取得する。 */
function getThreadKey(threadUrl: string, category: string, boardId: string) {
  try {
    const url = new URL(threadUrl);
    if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password) return null;
    const match = url.pathname.match(/^\/bbs\/read\.cgi\/([^/]+)\/(\d+)\/(\d+)(?:\/.*)?$/u);
    if (!SHITARABA_HOSTS.has(url.hostname.toLowerCase()) || !match || match[1] !== category || match[2] !== boardId) {
      return null;
    }
    return match[3];
  } catch {
    return null;
  }
}

/**
 * 板・スレッド情報からしたらばwrite.cgi用のフォームを組み立てる。
 * @param input 投稿内容と投稿先。
 * @param unixTime TIMEフィールドへ渡すUnix秒。省略時は連投判定を考慮して現在より10秒前。
 * @returns したらば以外はnull。投稿先スレッドが板と一致しない場合は例外。
 * @throws 板URLとスレッドURLのカテゴリ・板番号が一致しない場合。
 */
export function createShitarabaPostRequest(
  input: ShitarabaPostInput,
  unixTime = Math.floor(Date.now() / 1000) - 10,
): ShitarabaPostRequest | null {
  const location = getShitarabaBoardLocation(input.boardUrl);
  if (!location) return null;

  const threadKey = input.threadUrl ? getThreadKey(input.threadUrl, location.category, location.boardId) : undefined;
  if (input.threadUrl && !threadKey) throw new Error("したらばの板とスレッドURLが一致しません");

  const destinationKey = threadKey ?? "new";
  const endpoint = `${location.origin}/bbs/write.cgi/${location.category}/${location.boardId}/${destinationKey}/`;
  const fields: Record<string, string> = {
    DIR: location.category,
    BBS: location.boardId,
    TIME: String(unixTime),
    NAME: input.name,
    MAIL: input.mail,
    MESSAGE: input.message,
    submit: threadKey ? "書き込む" : "新規書き込み",
  };
  if (threadKey) fields.KEY = threadKey;
  else fields.SUBJECT = input.subject ?? "";

  return {
    endpoint,
    referer: threadKey
      ? getShitarabaThreadUrl(location, threadKey)
      : `${location.origin}/bbs/writebox.cgi/${location.category}/${location.boardId}/`,
    fields,
  };
}

/**
 * したらばのスレッドURLをrawmode.cgiの取得URLへ変換する。
 * @param threadUrl スレッド閲覧URL。
 * @param range 任意のレス番号またはレス範囲。
 * @returns 変換できない場合はnull。
 */
export function getShitarabaRawModeUrl(threadUrl: string, range = "") {
  try {
    const url = new URL(threadUrl);
    if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password) return null;
    if (!SHITARABA_HOSTS.has(url.hostname.toLowerCase())) return null;
    const match = url.pathname.match(/^\/bbs\/(?:read|rawmode)\.cgi\/([^/]+)\/(\d+)\/(\d+)(?:\/.*)?$/u);
    if (!match) return null;
    const [, category, boardId, threadKey] = match;
    const suffix = range ? `${range.replace(/^\/+|\/+$/gu, "")}` : "";
    return `${url.protocol}//jbbs.shitaraba.net/bbs/rawmode.cgi/${category}/${boardId}/${threadKey}/${suffix}`;
  } catch {
    return null;
  }
}

export { parseCgiSubjectLine as parseShitarabaSubjectLine } from "./cgiSubjectLine.ts";
