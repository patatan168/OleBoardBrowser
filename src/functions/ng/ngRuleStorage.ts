/** 旧配列と板別形式を読み込み、ルールの優先順を保ったまま端末へ保存する。 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { parseStoredSettingsJson } from "../common/parseStoredSettingsJson.ts";
import { createSerialTaskQueue } from "../common/serialTaskQueue.ts";
import { MAX_NG_RULES, type NgRule, normalizeNgRules } from "./ngRules";

const STORAGE_KEY = "ng-rules-v1";
const enqueue = createSerialTaskQueue();

type StoredNgRule = [position: number, rule: NgRule];
type StoredNgRules = {
  version: 2;
  global: StoredNgRule[];
  boards: Record<string, StoredNgRule[]>;
};

/** 保存キュー内で旧配列または板別形式を現在の一覧に変換する。 */
async function readNgRules(): Promise<NgRule[]> {
  const value = await AsyncStorage.getItem(STORAGE_KEY);
  if (value === null) return [];
  const parsed = parseStoredSettingsJson(value, "collection", "NG設定");
  return normalizeNgRules(Array.isArray(parsed) ? parsed : flattenStoredNgRules(parsed as Partial<StoredNgRules>));
}

/** 先行する保存を待ち、確定したNGルールを読み込む。 */
export function loadNgRules(): Promise<NgRule[]> {
  return enqueue(readNgRules);
}

/** 板別に保存したルールを、全板NGと板内NGを含む元の優先順へ戻す。 */
function flattenStoredNgRules({ version, global, boards }: Partial<StoredNgRules>): unknown[] {
  const error = "NG設定の保存データを読み込めませんでした。保存済みデータは変更していません。";
  if (version !== 2 || !Array.isArray(global) || !boards || typeof boards !== "object" || Array.isArray(boards)) {
    throw new Error(error);
  }
  const ordered = new Map<number, NgRule>();
  for (const group of [global, ...Object.values(boards)]) {
    if (!Array.isArray(group)) throw new Error(error);
    for (const entry of group) {
      if (!Array.isArray(entry) || entry.length !== 2) throw new Error(error);
      const [position, rule] = entry;
      if (!Number.isSafeInteger(position) || position < 0 || position >= MAX_NG_RULES || ordered.has(position)) {
        throw new Error(error);
      }
      ordered.set(position, rule);
    }
  }
  if ([...ordered.keys()].some((position) => position >= ordered.size)) throw new Error(error);
  return Array.from({ length: ordered.size }, (_, position) => ordered.get(position));
}

/** 一覧を板別形式へ変換し、読み込み時に元の優先順を復元できるよう番号を付ける。 */
function encodeNgRules(normalized: readonly NgRule[]): string {
  const global: StoredNgRule[] = [];
  const boards = new Map<string, StoredNgRule[]>();
  normalized.forEach((rule, position) => {
    if (rule.boardUrl === null) {
      global.push([position, rule]);
      return;
    }
    const group = boards.get(rule.boardUrl) ?? [];
    group.push([position, rule]);
    boards.set(rule.boardUrl, group);
  });
  const stored: StoredNgRules = { version: 2, global, boards: Object.fromEntries(boards) };
  return JSON.stringify(stored);
}

/**
 * NGルールを保存する。編集元の一覧が変わっていた場合は保存を拒否する。
 * @param rules 保存する全板のルール。
 * @param expected 編集元として表示していた一覧。バックアップ復元では省略する。
 */
export function saveNgRules(rules: readonly NgRule[], expected?: readonly NgRule[]): Promise<NgRule[]> {
  return enqueue(async () => {
    if (expected !== undefined && JSON.stringify(await readNgRules()) !== JSON.stringify(expected)) {
      throw new Error("NG設定が変更されています。表示内容を確認して、もう一度操作してください。");
    }
    const normalized = normalizeNgRules(rules);
    await AsyncStorage.setItem(STORAGE_KEY, encodeNgRules(normalized));
    return normalized;
  });
}
