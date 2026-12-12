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

  if (shitarabaLocation) {
    const threadsByKey = new Map<string, Thread>();
    for (const line of subject.split(/\r?\n/u)) {
      const parsed = parseShitarabaSubjectLine(line);
      if (!parsed || threadsByKey.has(parsed.key)) continue;
      threadsByKey.set(parsed.key, {
        key: parsed.key,
        title: decodeHtmlEntities(parsed.title),
        responseCount: parsed.responseCount,
        url: getShitarabaThreadUrl(shitarabaLocation, parsed.key),
      });
    }
    return [...threadsByKey.values()];
  }

  if (machiLocation) {
    return subject.split(/\r?\n/u).flatMap((line) => {
      const parsed = parseMachiSubjectLine(line);
      return parsed
        ? [{ ...parsed, title: decodeHtmlEntities(parsed.title), url: getMachiThreadUrl(machiLocation, parsed.key) }]
        : [];
    });
  }

  const readUrlPrefix = `${parsedBoardUrl.origin}/test/read.cgi/${boardName}/`;
  return subject.split(/\r?\n/).flatMap((line) => {
    const match = line.match(/^(\d+)\.dat<>(.*?)\s*\((\d+)\)\s*$/);
    if (!match) return [];

    const [, key, title, responseCount] = match;
    return [
      {
        key,
        title: decodeHtmlEntities(title.trim()),
        responseCount: Number(responseCount),
        url: eddistLocation ? getEddistThreadUrl(eddistLocation, key) : `${readUrlPrefix}${key}/`,
      },
    ];
  });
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
