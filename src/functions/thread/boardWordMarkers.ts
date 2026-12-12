/** 板ごとの本文マーカー設定を検証し、古い編集による上書きを防いで保存する。 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { getBoardUrlKey } from "../board/boardDisplay.ts";
import { parseStoredSettingsJson } from "../common/parseStoredSettingsJson.ts";
import { createSerialTaskQueue } from "../common/serialTaskQueue.ts";
import { RESPONSE_HIGHLIGHT_COLORS, type ResponseHighlightColor } from "../settings/interactionSettings.ts";

const STORAGE_KEY = "board-word-markers-v1";
export const MAX_BOARD_MARKER_WORDS = 100;
export const MAX_BOARD_MARKER_WORD_LENGTH = 200;
const MAX_BOARDS = 1_000;
const enqueue = createSerialTaskQueue();

/** レスを絞り込まず、指定した板の本文だけへ適用する設定。 */
export type BoardWordMarkerSetting = {
  boardUrl: string;
  words: string[];
  color: ResponseHighlightColor;
  enabled: boolean;
};

/** 保存候補1件を検証し、部分的に欠落させず正規化する。 */
function normalizeSetting(value: unknown): BoardWordMarkerSetting | null {
  if (!value || typeof value !== "object") return null;
  const item = value as Partial<BoardWordMarkerSetting>;
  if (
    typeof item.boardUrl !== "string" ||
    !/^https?:\/\/[^/\s]+(?:\/[^\s]*)?$/iu.test(item.boardUrl.trim()) ||
    !Array.isArray(item.words) ||
    item.words.length > MAX_BOARD_MARKER_WORDS ||
    typeof item.enabled !== "boolean" ||
    !RESPONSE_HIGHLIGHT_COLORS.some(({ value }) => value === item.color)
  )
    return null;
  const words: string[] = [];
  const seen = new Set<string>();
  for (const word of item.words) {
    if (typeof word !== "string" || !word.trim() || word.trim().length > MAX_BOARD_MARKER_WORD_LENGTH) return null;
    const normalized = word.trim();
    const key = normalized.toLocaleLowerCase();
    if (!seen.has(key)) words.push(normalized);
    seen.add(key);
  }
  return {
    boardUrl: getBoardUrlKey(item.boardUrl),
    words,
    color: item.color as ResponseHighlightColor,
    enabled: item.enabled,
  };
}

/** バックアップの検証にも用いる。重複板・不正項目・上限超過は除外する。 */
export function normalizeBoardWordMarkers(value: unknown): BoardWordMarkerSetting[] {
  if (!Array.isArray(value) || value.length > MAX_BOARDS) return [];
  const settings: BoardWordMarkerSetting[] = [];
  const seen = new Set<string>();
  for (const candidate of value) {
    const setting = normalizeSetting(candidate);
    if (!setting || seen.has(setting.boardUrl)) continue;
    seen.add(setting.boardUrl);
    settings.push(setting);
  }
  return settings;
}

/** 板URLの末尾スラッシュ差を無視して、指定した板だけの設定を返す。 */
export function getBoardWordMarkers(settings: readonly BoardWordMarkerSetting[], boardUrl: string) {
  const key = getBoardUrlKey(boardUrl);
  return settings.find((setting) => setting.boardUrl === key);
}

/** 保存値を検証し、不正な一部だけを空設定として上書きしない。 */
async function readSettings(): Promise<BoardWordMarkerSetting[]> {
  const raw = await AsyncStorage.getItem(STORAGE_KEY);
  if (raw === null) return [];
  const values = parseStoredSettingsJson(raw, "array", "キーワードマーカー") as unknown[];
  const settings = normalizeBoardWordMarkers(values);
  if (settings.length !== values.length) throw new Error("キーワードマーカーの保存データが正しくありません");
  return settings;
}

/** 保存待ちを終えてから、板別の本文マーカー設定を読み込む。 */
export function loadBoardWordMarkers(): Promise<BoardWordMarkerSetting[]> {
  return enqueue(readSettings);
}

/**
 * 設定一覧を保存し、編集開始時の保存実値が変わっていれば拒否する。
 * @param settings 保存する全板の設定。
 * @param expected 画面が編集元として表示していた一覧。バックアップ復元では省略する。
 * @returns 保存できた正規化済み一覧。
 */
export function saveBoardWordMarkers(settings: BoardWordMarkerSetting[], expected?: BoardWordMarkerSetting[]) {
  return enqueue(async () => {
    if (expected !== undefined && JSON.stringify(await readSettings()) !== JSON.stringify(expected)) {
      throw new Error("キーワードマーカーの設定が変更されています。表示内容を確認して、もう一度操作してください。");
    }
    const normalized = normalizeBoardWordMarkers(settings);
    if (normalized.length !== settings.length) throw new Error("キーワードマーカーの設定内容が正しくありません");
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
    return normalized;
  });
}
