import { parseBoardResponseLimit } from "@/functions/board/boardSetting";
import { getEddistBoardLocation, getEddistThreadUrl } from "@/functions/board/eddist";
import { getMachiBoardLocation, getMachiThreadUrl, parseMachiSubjectLine } from "@/functions/board/machi";
import {
  getShitarabaBoardLocation,
  getShitarabaSettingUrl,
  getShitarabaThreadUrl,
  parseShitarabaSubjectLine,
} from "@/functions/board/shitaraba";
import { decodeHtmlEntities } from "@/functions/common/decodeHtmlEntities";
import { fetchText } from "@/functions/common/fetchText";

export type Thread = {
  key: string;
  title: string;
  responseCount: number;
  url: string;
};

export type ThreadCatalog = {
  threads: Thread[];
  responseLimit: number | null;
};

/**
 * 板のsubject.txtを取得し、スレッド一覧へ変換する。
 * @param boardUrl subject.txtを提供する板URL。
 * @param signal 画面切り替えなどで取得を中断するシグナル。
 * @returns タイトル、レス数、閲覧URLを含むスレッド一覧。
 * @throws 板URLが不正、またはsubject.txtを取得できない場合。
 */
export async function fetchThreads(boardUrl: string, signal?: AbortSignal): Promise<Thread[]> {
  const normalizedBoardUrl = boardUrl.endsWith("/") ? boardUrl : `${boardUrl}/`;
  const parsedBoardUrl = new URL(normalizedBoardUrl);
  const shitarabaLocation = getShitarabaBoardLocation(normalizedBoardUrl);
  const machiLocation = getMachiBoardLocation(parsedBoardUrl);
  const eddistLocation = getEddistBoardLocation(parsedBoardUrl);
  const boardName = parsedBoardUrl.pathname.split("/").filter(Boolean).at(-1);
  if (!boardName) throw new Error("板URLが不正です");
  const subject = await fetchText(`${normalizedBoardUrl}subject.txt`, signal);

  if (subject.trimStart().startsWith("<")) throw new Error("subject.txtの代わりにHTMLが返されました");

  const threads: Thread[] = [];
  // したらばの重複行だけ除外する。他の形式では元の件数・出現順を維持する。
  const seen = shitarabaLocation ? new Set<string>() : null;
  const readUrlPrefix = `${parsedBoardUrl.origin}/test/read.cgi/${boardName}/`;
  // subject全体の分割配列や、flatMap用の各行の一時配列を作らない。
  let start = 0;
  while (start < subject.length) {
    const newline = subject.indexOf("\n", start);
    const end = newline < 0 ? subject.length : newline;
    const line = subject.slice(start, newline >= 0 && subject[end - 1] === "\r" ? end - 1 : end);
    start = end + 1;
    if (!line) continue;
    if (shitarabaLocation && seen) {
      const parsed = parseShitarabaSubjectLine(line);
      if (!parsed || seen.has(parsed.key)) continue;
      seen.add(parsed.key);
      threads.push({
        key: parsed.key,
        title: decodeHtmlEntities(parsed.title),
        responseCount: parsed.responseCount,
        url: getShitarabaThreadUrl(shitarabaLocation, parsed.key),
      });
    } else if (machiLocation) {
      const parsed = parseMachiSubjectLine(line);
      if (parsed)
        threads.push({
          ...parsed,
          title: decodeHtmlEntities(parsed.title),
          url: getMachiThreadUrl(machiLocation, parsed.key),
        });
    } else {
      const match = /^(\d+)\.dat<>(.*?)\s*\((\d+)\)\s*$/.exec(line);
      if (!match) continue;
      const key = match[1];
      threads.push({
        key,
        title: decodeHtmlEntities(match[2].trim()),
        responseCount: Number(match[3]),
        url: eddistLocation ? getEddistThreadUrl(eddistLocation, key) : `${readUrlPrefix}${key}/`,
      });
    }
  }
  return threads;
}

/**
 * 現行スレッド一覧と、板が明示する場合だけ最大レス数を取得する。
 * SETTING.TXTを提供しない板でもスレッド一覧は通常どおり返す。
 * @param boardUrl 取得対象の板URL。
 * @param signal 画面切り替えなどで取得を中断するシグナル。
 * @returns 現行スレッド一覧と任意の板固有レス上限。
 */
export async function fetchThreadCatalog(boardUrl: string, signal?: AbortSignal): Promise<ThreadCatalog> {
  const normalizedBoardUrl = boardUrl.endsWith("/") ? boardUrl : `${boardUrl}/`;
  const shitarabaLocation = getShitarabaBoardLocation(normalizedBoardUrl);
  const settingUrl = shitarabaLocation
    ? getShitarabaSettingUrl(shitarabaLocation)
    : new URL("SETTING.TXT", normalizedBoardUrl).toString();
  const [threads, settingText] = await Promise.all([
    fetchThreads(normalizedBoardUrl, signal),
    fetchText(settingUrl, signal).catch((reason) => {
      if (signal?.aborted) throw reason;
      return null;
    }),
  ]);
  return { threads, responseLimit: settingText ? parseBoardResponseLimit(settingText) : null };
}
