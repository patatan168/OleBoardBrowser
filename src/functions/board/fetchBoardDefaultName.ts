/** 板の名無し名を取得し、スレッド再表示時のヘッダーを確定済みの状態から描画できるよう保持する。 */

import { getBoardUrlKey } from "@/functions/board/boardDisplay";
import { parseBoardSettingValue } from "@/functions/board/boardSetting";
import { normalizeHttpBoardUrl } from "@/functions/board/boardUrl";
import { getShitarabaBoardLocation, getShitarabaSettingUrl } from "@/functions/board/shitaraba";
import { decodeHtmlEntities } from "@/functions/common/decodeHtmlEntities";
import { fetchText } from "@/functions/common/fetchText";
import { setRecentEntry } from "../common/setRecentEntry.ts";

const BOARD_DEFAULT_NAME_CACHE_LIMIT = 64;
const boardDefaultNameCache = new Map<string, { name: string | null; request: number }>();
let requestSequence = 0;

/** 取得済みの名無し名を同期参照する。設定なしはnull、未取得はundefinedで区別する。 */
export function getCachedBoardDefaultName(boardUrl: string): string | null | undefined {
  return boardDefaultNameCache.get(getBoardUrlKey(normalizeHttpBoardUrl(boardUrl)))?.name;
}

/** 成功した取得結果だけを直近64板分保持し、通信失敗で確定値を失わないようにする。 */
function rememberBoardDefaultName(key: string, name: string | null, request: number): void {
  // 先に開始した取得が後から完了しても、より新しい成功結果を上書きしない。
  const cached = boardDefaultNameCache.get(key);
  if (cached && cached.request > request) return;
  setRecentEntry(boardDefaultNameCache, key, { name, request }, BOARD_DEFAULT_NAME_CACHE_LIMIT);
}

/**
 * 板URLに対応するSETTING.TXTから名無し名を取得する。
 *
 * @param boardUrl 対象板のURL。
 * @param signal 画面切り替えなどで取得を中断するシグナル。
 * @returns HTML表現を除去した名無し名。設定がない場合はnull。
 * @throws URL不正、通信失敗、HTTPエラーが発生した場合。
 */
export async function fetchBoardDefaultName(boardUrl: string, signal?: AbortSignal): Promise<string | null> {
  const request = ++requestSequence;
  const normalizedBoardUrl = normalizeHttpBoardUrl(boardUrl);
  const shitarabaLocation = getShitarabaBoardLocation(normalizedBoardUrl);
  const directoryUrl = new URL(shitarabaLocation?.boardUrl ?? normalizedBoardUrl);
  if (!directoryUrl.pathname.endsWith("/")) directoryUrl.pathname += "/";
  const settingUrl = shitarabaLocation
    ? getShitarabaSettingUrl(shitarabaLocation)
    : new URL("SETTING.TXT", directoryUrl).toString();
  const loadSettingText = async () => {
    const text = await fetchText(settingUrl, signal);
    if (!/^BBS_[A-Z0-9_]+=.*$/mu.test(text)) throw new Error("SETTING.TXTの内容を確認できませんでした");
    return text;
  };
  let settingText: string;
  try {
    settingText = await loadSettingText();
  } catch (reason) {
    if (signal?.aborted) throw reason;
    settingText = await loadSettingText();
  }
  const value = parseBoardSettingValue(settingText, "BBS_NONAME_NAME");
  const defaultName = value ? decodeHtmlEntities(value.replace(/<[^>]*>/g, "")).trim() || null : null;
  if (!signal?.aborted) rememberBoardDefaultName(getBoardUrlKey(normalizedBoardUrl), defaultName, request);
  return defaultName;
}
