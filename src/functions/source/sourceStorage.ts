/** 掲示板ソースの保存実値と編集時の一致を確認し、保存を順序付ける。 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { parseStoredSettingsJson } from "../common/parseStoredSettingsJson.ts";
import { createSerialTaskQueue } from "../common/serialTaskQueue.ts";

const enqueue = createSerialTaskQueue();
const STORAGE_KEY = "bbs-sources-v1";

export type BbsSource = {
  id: string;
  name: string;
  menuUrl: string;
};

export const DEFAULT_SOURCES: BbsSource[] = [];

/**
 * 端末に保存された掲示板設定を読み込む。
 * @returns 保存済み設定。未保存時は空の一覧。破損時は例外。
 */
async function readSources(): Promise<BbsSource[]> {
  const value = await AsyncStorage.getItem(STORAGE_KEY);
  if (value === null) return DEFAULT_SOURCES;

  const sources = parseStoredSettingsJson(value, "array", "掲示板設定") as BbsSource[];
  if (
    sources.some(
      (source) =>
        !source ||
        typeof source.id !== "string" ||
        typeof source.name !== "string" ||
        typeof source.menuUrl !== "string",
    )
  ) {
    throw new Error("掲示板設定を読み込めませんでした。保存データの形式が正しくありません。");
  }
  return sources;
}

/** 保存待ちが完了してから、掲示板設定を読み込む。 */
export function loadSources(): Promise<BbsSource[]> {
  return enqueue(readSources);
}

/** 空一覧も保存する。画面編集時は読込済み一覧との一致を確認し、古い編集を拒否する。 */
export function saveSources(sources: BbsSource[], expected?: BbsSource[]) {
  return enqueue(async () => {
    if (expected !== undefined && JSON.stringify(await readSources()) !== JSON.stringify(expected)) {
      throw new Error("掲示板設定が変更されています。読み直した一覧を確認して、もう一度操作してください。");
    }
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(sources));
    return sources;
  });
}
