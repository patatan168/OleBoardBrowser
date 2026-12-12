/** 名前付け設定のルールを保存・検証し、レス表示へ適用する。 */

import AsyncStorage from "@react-native-async-storage/async-storage";
import { getBoardUrlKey } from "../board/boardDisplay.ts";
import { parseStoredSettingsJson } from "../common/parseStoredSettingsJson.ts";
import { createSerialTaskQueue } from "../common/serialTaskQueue.ts";
import type { typeParseDat } from "../dat/parseDat.ts";

const STORAGE_KEY = "board-response-aliases-v1";
const enqueue = createSerialTaskQueue();
const MAX_RULES = 5000;
const MAX_PATTERN_LENGTH = 1000;
const MAX_NAME_LENGTH = 40;

export type ResponseAliasKind = "id" | "secondaryId" | "wacchoi";
export type ResponseAliasPatternKind = "exact" | "text" | "regex";

export type BoardResponseAlias = {
  id: string;
  boardUrl: string;
  kind: ResponseAliasKind;
  pattern: string;
  patternKind: ResponseAliasPatternKind;
  name: string;
  enabled: boolean;
  createdAt: number;
};

export type ResponseAliasRuleDraft = Pick<BoardResponseAlias, "boardUrl" | "kind" | "pattern" | "patternKind" | "name">;

export type ResponseAliasSeed = Pick<typeParseDat, "index" | "wacchoi" | "id" | "secondaryId"> & {
  boardUrl: string;
  /** 長押し元のスレッド内に、有効な第2IDを持つレスが存在するか。 */
  secondaryIdAvailable?: boolean;
};

type LegacyBoardResponseAlias = {
  boardUrl?: unknown;
  kind?: unknown;
  identity?: unknown;
  name?: unknown;
};

export type CompiledResponseAliases = {
  exact: ReadonlyMap<string, string>;
  patterns: readonly {
    kind: ResponseAliasKind;
    name: string;
    test: (value: string) => boolean;
  }[];
};

const PATTERN_KINDS: readonly ResponseAliasPatternKind[] = ["exact", "text", "regex"];

/** 名前付けルールの入力内容を検証し、利用者向けのエラーを返す。 */
export function validateResponseAliasDraft(draft: ResponseAliasRuleDraft): string | null {
  const boardUrl = getBoardUrlKey(draft.boardUrl);
  const pattern = draft.pattern.trim();
  const name = draft.name.trim();
  if (!boardUrl) return "名前付けには板URLが必要です";
  if (draft.kind !== "id" && draft.kind !== "secondaryId" && draft.kind !== "wacchoi") {
    return "名前付けの対象が不正です";
  }
  if (!pattern) return "一致パターンを入力してください";
  if (pattern.length > MAX_PATTERN_LENGTH) return `一致パターンは${MAX_PATTERN_LENGTH}文字以内で入力してください`;
  if (!name) return "表示する名前を入力してください";
  if (name.length > MAX_NAME_LENGTH) return `表示する名前は${MAX_NAME_LENGTH}文字以内で入力してください`;
  if (!PATTERN_KINDS.includes(draft.patternKind)) return "一致方法が不正です";
  if (draft.patternKind === "regex") {
    try {
      new RegExp(pattern, "iu");
    } catch {
      return "正規表現が正しくありません";
    }
  }
  return null;
}

/** 入力中の値から保存可能な名前付けルールを生成する。 */
export function createResponseAliasRule(draft: ResponseAliasRuleDraft): BoardResponseAlias {
  const validationError = validateResponseAliasDraft(draft);
  if (validationError) throw new Error(validationError);
  return {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
    boardUrl: getBoardUrlKey(draft.boardUrl),
    kind: draft.kind,
    pattern: draft.pattern.trim(),
    patternKind: draft.patternKind,
    name: draft.name.trim(),
    enabled: true,
    createdAt: Date.now(),
  };
}

/** 保存値1件を検証し、旧形式も現在のルール形式へ移行する。 */
function normalizeAlias(value: unknown, legacyIndex: number): BoardResponseAlias | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Partial<BoardResponseAlias> & LegacyBoardResponseAlias;
  const boardUrl = typeof candidate.boardUrl === "string" ? getBoardUrlKey(candidate.boardUrl) : "";
  const legacyPattern = typeof candidate.identity === "string" ? candidate.identity : "";
  const pattern = typeof candidate.pattern === "string" ? candidate.pattern.trim() : legacyPattern.trim();
  const patternKind = PATTERN_KINDS.includes(candidate.patternKind as ResponseAliasPatternKind)
    ? (candidate.patternKind as ResponseAliasPatternKind)
    : "exact";
  const name = typeof candidate.name === "string" ? candidate.name.trim() : "";
  const kind = candidate.kind as ResponseAliasKind;
  const draft = { boardUrl, kind, pattern, patternKind, name };
  if (validateResponseAliasDraft(draft)) return null;
  return {
    ...draft,
    id: typeof candidate.id === "string" && candidate.id.trim() ? candidate.id : `legacy-${legacyIndex}`,
    enabled: candidate.enabled !== false,
    createdAt:
      typeof candidate.createdAt === "number" && Number.isFinite(candidate.createdAt)
        ? candidate.createdAt
        : legacyIndex,
  };
}

/** 任意の値から、保存可能な板別名前付けルールを作る。 */
export function normalizeResponseAliases(value: unknown): BoardResponseAlias[] {
  if (!Array.isArray(value)) return [];
  const aliases = new Map<string, BoardResponseAlias>();
  value.slice(0, MAX_RULES).forEach((item, index) => {
    const alias = normalizeAlias(item, index);
    if (!alias) return;
    aliases.set(`${alias.boardUrl}\u0000${alias.kind}\u0000${alias.patternKind}\u0000${alias.pattern}`, alias);
  });
  return [...aliases.values()];
}

/** 保存キュー内で旧形式を含めて名前付けルールを読み込む。 */
async function readResponseAliases(): Promise<BoardResponseAlias[]> {
  const value = await AsyncStorage.getItem(STORAGE_KEY);
  if (value === null) return [];
  return normalizeResponseAliases(parseStoredSettingsJson(value, "array", "名前付け設定"));
}

/** 先行する保存を待ち、確定した全板の名前付けルールを読み込む。 */
export function loadResponseAliases(): Promise<BoardResponseAlias[]> {
  return enqueue(readResponseAliases);
}

/**
 * 名前付けルールを保存する。編集元の一覧が変わっていた場合は保存を拒否する。
 * @param aliases 保存する全板のルール。
 * @param expected 編集元として表示していた一覧。バックアップ復元では省略する。
 */
export function saveResponseAliases(
  aliases: readonly BoardResponseAlias[],
  expected?: readonly BoardResponseAlias[],
): Promise<BoardResponseAlias[]> {
  return enqueue(async () => {
    if (expected !== undefined && JSON.stringify(await readResponseAliases()) !== JSON.stringify(expected)) {
      throw new Error("名前付け設定が変更されています。表示内容を確認して、もう一度操作してください。");
    }
    const normalized = normalizeResponseAliases(aliases);
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
    return normalized;
  });
}

/** 指定板に属する名前付けルールだけを読み込む。 */
export async function loadBoardResponseAliases(boardUrl: string): Promise<BoardResponseAlias[]> {
  const boardKey = getBoardUrlKey(boardUrl);
  return (await loadResponseAliases()).filter((alias) => alias.boardUrl === boardKey);
}

/** 名前付けルールを、レスごとに繰り返し利用できる判定器へ変換する。 */
export function createResponseAliasMap(aliases: readonly BoardResponseAlias[]): CompiledResponseAliases {
  const enabled = aliases.filter((alias) => alias.enabled).sort((left, right) => right.createdAt - left.createdAt);
  const exact = new Map<string, string>();
  const patterns: CompiledResponseAliases["patterns"][number][] = [];
  for (const alias of enabled) {
    if (alias.patternKind === "exact") {
      const key = `${alias.kind}\u0000${alias.pattern}`;
      if (!exact.has(key)) exact.set(key, alias.name);
      continue;
    }
    if (alias.patternKind === "regex") {
      const expression = new RegExp(alias.pattern, "iu");
      patterns.push({ kind: alias.kind, name: alias.name, test: (value: string) => expression.test(value) });
      continue;
    }
    patterns.push({ kind: alias.kind, name: alias.name, test: (value: string) => value.includes(alias.pattern) });
  }
  return { exact, patterns };
}

/** 種類と識別子に一致する登録名を取得する。 */
export function getIdentityAliasName(
  aliases: CompiledResponseAliases,
  kind: ResponseAliasKind,
  identity: string,
): string | null {
  const exact = aliases.exact.get(`${kind}\u0000${identity}`);
  if (exact) return exact;
  return aliases.patterns.find((alias) => alias.kind === kind && alias.test(identity))?.name ?? null;
}

/** ワッチョイ、ID、第2IDの順にレスへ表示する名前を解決する。 */
export function getResponseAliasName(
  aliases: CompiledResponseAliases,
  item: Pick<typeParseDat, "wacchoi" | "id" | "secondaryId">,
): string | null {
  if (aliases.exact.size === 0 && aliases.patterns.length === 0) return null;
  return (
    (item.wacchoi ? getIdentityAliasName(aliases, "wacchoi", item.wacchoi) : null) ??
    (item.id ? getIdentityAliasName(aliases, "id", item.id) : null) ??
    (item.secondaryId ? getIdentityAliasName(aliases, "secondaryId", item.secondaryId) : null)
  );
}
