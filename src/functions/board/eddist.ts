const EDDGE_HOST = "bbs.eddibb.cc";
const EDDGE_BOARD_KEY = "liveedge";
const EDDGE_BOARD_PATH = "/" + EDDGE_BOARD_KEY;
const EDDGE_THREAD_PATH = new RegExp(
  `^(?:(?:/test/read\\.cgi)?${EDDGE_BOARD_PATH}/(\\d+)(?:/.*)?|${EDDGE_BOARD_PATH}/dat/(\\d+)\\.dat)$`,
  "u",
);

export type EddistBoardLocation = {
  boardKey: string;
  boardUrl: string;
};

export type EddistThreadLocation = EddistBoardLocation & {
  threadKey: string;
};

/** 対応ホストと認証情報を確認し、文字列は一度だけURLへ変換する。 */
function getEddistUrl(inputUrl: string | URL): URL | null {
  try {
    const url = typeof inputUrl === "string" ? new URL(inputUrl) : inputUrl;
    if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password) return null;
    return url.hostname.toLowerCase() === EDDGE_HOST ? url : null;
  } catch {
    return null;
  }
}

/** エッヂのトップURLから、登録対象の板を返す。 */
export function getEddgeTopBoard(inputUrl: string) {
  const url = getEddistUrl(inputUrl);
  if (!url || (url.pathname !== "/" && url.pathname !== "")) return null;
  return { name: "エッヂ", url: url.origin + EDDGE_BOARD_PATH + "/" };
}

/** エッヂの板・スレッド・DAT URLから板情報を取得する。 */
export function getEddistBoardLocation(inputUrl: string | URL): EddistBoardLocation | null {
  const url = getEddistUrl(inputUrl);
  if (!url) return null;
  const path = url.pathname;
  if (path !== EDDGE_BOARD_PATH && path !== EDDGE_BOARD_PATH + "/" && !EDDGE_THREAD_PATH.test(path)) return null;
  return { boardKey: EDDGE_BOARD_KEY, boardUrl: url.origin + EDDGE_BOARD_PATH + "/" };
}

/** エッヂのスレッドまたはDAT URLからスレッド情報を取得する。 */
export function getEddistThreadLocation(inputUrl: string | URL): EddistThreadLocation | null {
  const url = getEddistUrl(inputUrl);
  if (!url) return null;
  const match = EDDGE_THREAD_PATH.exec(url.pathname);
  if (!match) return null;
  return { boardKey: EDDGE_BOARD_KEY, boardUrl: url.origin + EDDGE_BOARD_PATH + "/", threadKey: match[1] ?? match[2] };
}

/** エッヂの正規スレッド閲覧URLを組み立てる。 */
export function getEddistThreadUrl(location: EddistBoardLocation, threadKey: string) {
  return `${location.boardUrl}${threadKey}`;
}

/** エッヂのスレッドURLをDAT URLへ変換する。 */
export function getEddistDatUrl(inputUrl: string) {
  const location = getEddistThreadLocation(inputUrl);
  return location ? `${location.boardUrl}dat/${location.threadKey}.dat` : null;
}
