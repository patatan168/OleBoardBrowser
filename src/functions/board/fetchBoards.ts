/** BBSMENUの候補探索・解析と、互換掲示板の単一板登録を行う。 */
import { decodeHtmlEntities } from "@/functions/common/decodeHtmlEntities";
import { fetchText } from "@/functions/common/fetchText";
import { normalizeHttpBoardUrl, readPreferredBoardUrl, resolveHttpBoardUrl } from "./boardUrl";
import { parseCgiSubjectLine } from "./cgiSubjectLine";
import { getEddgeTopBoard, getEddistBoardLocation } from "./eddist";
import { getKnownBoardMenuFallback, getKnownBoardMenuKind, isCompleteKnownBoardMenu } from "./knownBoardMenus";
import { getMachiBoardLocation } from "./machi";
import { getOpen2chBoardLocation } from "./open2ch";
import { getShitarabaBoardLocation, getShitarabaSettingUrl } from "./shitaraba";

export type Board = {
  name: string;
  url: string;
};

export const FEEDBACK_BOARD: Board = {
  name: "Ole Board Browser 要望・テスト板",
  url: "https://oimo.bbs.patatan.com/ole_board_browser/",
};

export type BoardCategory = {
  name: string;
  boards: Board[];
};

type BoardMenuJson = {
  menu_list?: Array<{
    category_name?: string;
    category_content?: Array<{ board_name?: string; url?: string }>;
  }>;
};

type DirectBoardLocation = {
  boardUrl: string;
  settingUrl?: string;
  cgiSubject?: boolean;
};

/** 掲示板ごとの板URL、subject.txt形式、取得失敗時の案内を同時に決める。 */
function resolveKnownDirectBoard(inputUrl: string): (DirectBoardLocation & { failureMessage: string }) | null {
  if (inputUrl.replace(/\/?$/, "/") === FEEDBACK_BOARD.url) {
    return { boardUrl: FEEDBACK_BOARD.url, failureMessage: "要望・テスト板のスレッド一覧を取得できませんでした" };
  }
  const eddist = getEddistBoardLocation(inputUrl);
  if (eddist)
    return { boardUrl: eddist.boardUrl, failureMessage: "エッヂのSETTING.TXTまたはsubject.txtを取得できませんでした" };

  const shitaraba = getShitarabaBoardLocation(inputUrl);
  if (shitaraba) {
    return {
      boardUrl: shitaraba.boardUrl,
      settingUrl: getShitarabaSettingUrl(shitaraba),
      cgiSubject: true,
      failureMessage: "したらば掲示板の設定またはsubject.txtを取得できませんでした",
    };
  }

  const machi = getMachiBoardLocation(inputUrl);
  if (machi) {
    return {
      boardUrl: machi.boardUrl,
      cgiSubject: true,
      failureMessage: "まちBBSのSETTING.TXTまたはsubject.txtを取得できませんでした",
    };
  }

  const open2ch = getOpen2chBoardLocation(inputUrl);
  if (open2ch) {
    return {
      boardUrl: open2ch.boardUrl,
      failureMessage: "オープン2chのSETTING.TXTまたはsubject.txtを取得できませんでした",
    };
  }
  return null;
}

/**
 * HTMLタグを除去し、HTML文字参照を表示文字へ戻す。
 * @param value BBSMENU内のHTML文字列。
 * @returns プレーンテキスト。
 */
function decodeEntities(value: string) {
  return decodeHtmlEntities(value.replace(/<[^>]*>/g, "")).trim();
}

/**
 * 5ch互換板のSETTING.TXTから表示用の正式な板名を取得する。
 * @param text SETTING.TXTの本文。
 * @returns BBS_TITLEの表示文字列。未設定の場合はnull。
 */
function parseBoardTitle(text: string) {
  const title = text.match(/^BBS_TITLE=(.*)$/m)?.[1];
  if (title === undefined) return null;
  return decodeEntities(title) || null;
}

/**
 * JSON形式のBBSMENUをカテゴリ別の板一覧へ変換する。
 * @param text JSON形式のBBSMENU本文。
 * @param menuUrl 相対リンクを解決する取得元URL。
 * @returns カテゴリ別の板一覧。
 */
function parseJsonMenu(text: string, menuUrl: string): BoardCategory[] {
  const json = JSON.parse(text) as BoardMenuJson;

  return (json.menu_list ?? []).flatMap((category) => {
    const boards = (category.category_content ?? []).flatMap((board) => {
      if (
        typeof board?.board_name !== "string" ||
        !board.board_name ||
        typeof board.url !== "string" ||
        !board.url.trim()
      )
        return [];
      const url = resolveHttpBoardUrl(board.url, menuUrl);
      return url ? [{ name: board.board_name, url }] : [];
    });
    return category.category_name && boards.length > 0 ? [{ name: category.category_name, boards }] : [];
  });
}

/**
 * 従来のHTML形式BBSMENUをカテゴリ別の板一覧へ変換する。
 * @param text HTML形式のBBSMENU本文。
 * @param menuUrl 相対リンク解決に使うBBSMENU URL。
 * @returns カテゴリ別の板一覧。
 */
function parseHtmlMenu(text: string, menuUrl: string): BoardCategory[] {
  const categories: BoardCategory[] = [];
  let current: BoardCategory | null = null;
  // タグ名と属性名の境界を限定し、BRから次の見出しまでの板リンクを飲み込まない。
  const tokenPattern =
    /<b(?=\s|>)[^>]*>([\s\S]*?)<\/b\s*>|<a(?=\s)[^>]*\shref\s*=\s*["']?([^"'\s>]+)["']?[^>]*>([\s\S]*?)<\/a\s*>/gi;

  for (const match of text.matchAll(tokenPattern)) {
    if (match[1] !== undefined) {
      if (current && current.boards.length > 0) categories.push(current);
      current = { name: decodeEntities(match[1]) || "その他", boards: [] };
      continue;
    }

    if (!current) continue;

    const url = resolveHttpBoardUrl(match[2], menuUrl);
    if (!url) continue;
    const name = decodeEntities(match[3]);
    if (name) current.boards.push({ name, url });
  }

  if (current && current.boards.length > 0) categories.push(current);
  return categories;
}

/**
 * 入力URLから標準的なBBSMENU候補URLを組み立てる。
 * @param inputUrl トップページ、BBSMENU、または板のURL。
 * @returns 重複を除いた取得候補URL。
 */
function getMenuCandidates(inputUrl: string) {
  const url = new URL(normalizeHttpBoardUrl(inputUrl));
  const isMenuFile = /\/bbsmenu\.(json|html?)$/i.test(url.pathname);
  const directoryUrl = new URL(url.toString());
  if (!directoryUrl.pathname.endsWith("/")) directoryUrl.pathname += "/";
  const candidates = isMenuFile
    ? [url.toString(), new URL("/bbsmenu.json", url).toString(), new URL("/bbsmenu.html", url).toString()]
    : [
        new URL("bbsmenu.json", directoryUrl).toString(),
        new URL("bbsmenu.html", directoryUrl).toString(),
        new URL("/bbsmenu.json", url).toString(),
        new URL("/bbsmenu.html", url).toString(),
      ];
  return [...new Set(candidates)];
}

/**
 * BBSMENUを持たない単一板URLをsubject.txtの存在から検出する。
 * @param location 正規化済み板URLと、掲示板固有の取得先・形式。
 * @param signal 呼び出し元から通信を中断するシグナル。
 * @returns 直接登録用の板一覧。板でない場合は空配列。
 */
async function fetchDirectBoard(location: DirectBoardLocation, signal?: AbortSignal): Promise<BoardCategory[]> {
  const boardUrl = new URL(location.boardUrl);
  if (!boardUrl.pathname.endsWith("/")) boardUrl.pathname += "/";

  const boardId = boardUrl.pathname.split("/").filter(Boolean).at(-1);
  if (!boardId) return [];

  const settingUrl = location.settingUrl ?? new URL("SETTING.TXT", boardUrl).toString();
  const [subject, setting] = await Promise.all([
    fetchText(new URL("subject.txt", boardUrl).toString(), signal),
    fetchText(settingUrl, signal).catch((error) => {
      if (signal?.aborted) throw error;
      return null;
    }),
  ]);
  const hasSupportedSubject = location.cgiSubject
    ? subject.split(/\r?\n/u).some((line) => parseCgiSubjectLine(line) !== null)
    : /^\d+\.dat<>/m.test(subject);
  if (!hasSupportedSubject) return [];

  const boardName = setting ? parseBoardTitle(setting) : null;
  return [{ name: "直接登録", boards: [{ name: boardName ?? decodeURIComponent(boardId), url: boardUrl.toString() }] }];
}

/** 一つの通信方式で実際の板一覧または単一板を読み込む。 */
async function readBoardMenu(normalizedInputUrl: string, signal?: AbortSignal): Promise<BoardCategory[]> {
  const knownMenuKind = getKnownBoardMenuKind(normalizedInputUrl);
  const directLocation = resolveKnownDirectBoard(normalizedInputUrl);
  if (directLocation) {
    const directBoard = await fetchDirectBoard(directLocation, signal).catch((error) => {
      if (signal?.aborted) throw error;
      return [];
    });
    if (directBoard.length > 0) return directBoard;
    throw new Error(directLocation.failureMessage);
  }

  for (const menuUrl of getMenuCandidates(normalizedInputUrl)) {
    try {
      const text = await fetchText(menuUrl, signal);
      const categories = text.trimStart().startsWith("{") ? parseJsonMenu(text, menuUrl) : parseHtmlMenu(text, menuUrl);
      if (categories.length === 0) continue;
      if (knownMenuKind && !isCompleteKnownBoardMenu(knownMenuKind, categories)) continue;
      return categories;
    } catch (error) {
      if (signal?.aborted) throw error;
      // 候補URLが取得・解析できなければ次の標準的なBBSMENU URLを試す。
    }
  }

  if (knownMenuKind) throw new Error("板一覧を取得できませんでした");

  try {
    const directBoard = await fetchDirectBoard({ boardUrl: normalizedInputUrl }, signal);
    if (directBoard.length > 0) return directBoard;
  } catch (error) {
    if (signal?.aborted) throw error;
    // BBSMENUでも単一板URLでもなければ、利用者へ対応形式を案内する。
  }

  throw new Error("BBSMENUまたはsubject.txtを取得できませんでした。対応する形式のURLを指定してください。");
}

/** 入力URLを検証してHTTPSを優先し、対応する通信方式を試してから同梱一覧を使う。 */
export async function fetchBoards(inputUrl: string, signal?: AbortSignal): Promise<BoardCategory[]> {
  const url = resolveHttpBoardUrl(inputUrl);
  if (!url) throw new Error("認証情報を含まないHTTP(S)の掲示板URLを入力してください");
  const top = getEddgeTopBoard(url);
  if (top) return [{ name: "エッヂ掲示板", boards: [top] }];
  try {
    return (await readPreferredBoardUrl(url, readBoardMenu, signal)).value;
  } catch (error) {
    const kind = getKnownBoardMenuKind(url);
    if (signal?.aborted || !kind || resolveKnownDirectBoard(url)) throw error;
    return getKnownBoardMenuFallback(kind);
  }
}
