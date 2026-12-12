/** NGルールの型、入力検証、インポート形式を定義する。 */
import { getBoardFallbackName, getBoardUrlKey } from "@/functions/board/boardDisplay";
import type { typeParseDat } from "@/functions/dat/parseDat";

/** 端末保存とインポートで扱うNGルールの最大件数。 */
export const MAX_NG_RULES = 5000;
const EXPORT_VERSION = 1;
const MAX_PATTERN_LENGTH = 1000;
const MAX_IMPORT_LENGTH = 5 * 1024 * 1024;

export type NgField = "name" | "wacchoi" | "id" | "body" | "title";
export type NgScope = "board" | "global";
export type NgPatternKind = "text" | "regex";
export type NgDisplayMode = "hide" | "tap-to-reveal";

export type NgRule = {
  id: string;
  field: NgField;
  pattern: string;
  patternKind: NgPatternKind;
  scope: NgScope;
  boardUrl: string | null;
  boardName?: string | null;
  displayMode: NgDisplayMode;
  chain: boolean;
  enabled: boolean;
  createdAt: number;
};

export type NgRuleDraft = Pick<
  NgRule,
  "field" | "pattern" | "patternKind" | "scope" | "boardUrl" | "boardName" | "displayMode" | "chain"
>;
export type NgRuleSeed = Pick<typeParseDat, "index" | "name" | "wacchoi" | "id" | "secondaryId" | "body"> & {
  boardUrl?: string;
  preferredField?: NgField;
  preferredPattern?: string;
  sourceLabel?: string;
  bulkIdentityPatterns?: Readonly<{
    wacchoi: readonly string[];
    id: readonly string[];
  }>;
};

export type NgMatch = {
  displayMode: NgDisplayMode;
  ruleId: string;
  chain: boolean;
};

type NgRulesExport = {
  format: "ole-board-browser-ng-rules";
  version: number;
  exportedAt: string;
  rules: NgRule[];
};

const NG_FIELDS: readonly NgField[] = ["name", "wacchoi", "id", "body", "title"];
const NG_SCOPES: readonly NgScope[] = ["board", "global"];
const NG_PATTERN_KINDS: readonly NgPatternKind[] = ["text", "regex"];
const NG_DISPLAY_MODES: readonly NgDisplayMode[] = ["hide", "tap-to-reveal"];

/** スレタイNGでは意味を持たないレス表示方法と連鎖設定を固定する。 */
function normalizeNgRuleBehavior(draft: NgRuleDraft): NgRuleDraft {
  return draft.field === "title" ? { ...draft, displayMode: "hide", chain: false } : draft;
}

export { getBoardUrlKey as normalizeNgBoardUrl };

/** NGルールの入力内容を検証し、利用者へ表示できるエラーを返す。 */
export function validateNgRuleDraft(draft: NgRuleDraft): string | null {
  const pattern = draft.pattern.trim();
  if (!pattern) return "NGパターンを入力してください";
  if (pattern.length > MAX_PATTERN_LENGTH) return `NGパターンは${MAX_PATTERN_LENGTH}文字以内で入力してください`;
  if (!NG_FIELDS.includes(draft.field)) return "NG対象が不正です";
  if (!NG_SCOPES.includes(draft.scope)) return "NG範囲が不正です";
  if (!NG_PATTERN_KINDS.includes(draft.patternKind)) return "一致方法が不正です";
  if (!NG_DISPLAY_MODES.includes(draft.displayMode)) return "表示方法が不正です";
  if (typeof draft.chain !== "boolean") return "連鎖設定が不正です";
  if (draft.scope === "board" && !draft.boardUrl?.trim()) return "板内NGには板URLが必要です";
  if (draft.patternKind === "regex") {
    try {
      new RegExp(pattern, "iu");
    } catch {
      return "正規表現が正しくありません";
    }
  }
  return null;
}

/** 検証済みの入力と旧保存値を同じ形式へ整え、板内NGに表示用の板名を補う。 */
function normalizeValidNgRuleDraft(draft: NgRuleDraft): NgRuleDraft {
  const boardUrl = draft.boardUrl ?? "";
  const isBoardRule = draft.scope === "board";
  return {
    ...draft,
    pattern: draft.pattern.trim(),
    boardUrl: isBoardRule ? getBoardUrlKey(boardUrl) : null,
    boardName: isBoardRule ? draft.boardName?.trim() || getBoardFallbackName(boardUrl) : null,
  };
}

/** 入力中の値から保存可能なNGルールを生成する。 */
export function createNgRule(draft: NgRuleDraft): NgRule {
  const normalizedDraft = normalizeNgRuleBehavior(draft);
  const validationError = validateNgRuleDraft(normalizedDraft);
  if (validationError) throw new Error(validationError);
  return {
    ...normalizeValidNgRuleDraft(normalizedDraft),
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
    enabled: true,
    createdAt: Date.now(),
  };
}

/** 保存値1件を検証済みNGルールへ変換する。 */
function normalizeRule(value: unknown): NgRule | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Partial<NgRule>;
  if (
    typeof candidate.id !== "string" ||
    typeof candidate.pattern !== "string" ||
    typeof candidate.enabled !== "boolean" ||
    typeof candidate.createdAt !== "number" ||
    !NG_FIELDS.includes(candidate.field as NgField) ||
    !NG_SCOPES.includes(candidate.scope as NgScope) ||
    !NG_PATTERN_KINDS.includes(candidate.patternKind as NgPatternKind) ||
    !NG_DISPLAY_MODES.includes(candidate.displayMode as NgDisplayMode)
  ) {
    return null;
  }
  const draft = normalizeNgRuleBehavior({
    field: candidate.field as NgField,
    pattern: candidate.pattern,
    patternKind: candidate.patternKind as NgPatternKind,
    scope: candidate.scope as NgScope,
    boardUrl: typeof candidate.boardUrl === "string" ? candidate.boardUrl : null,
    boardName: typeof candidate.boardName === "string" ? candidate.boardName : null,
    displayMode: candidate.displayMode as NgDisplayMode,
    chain: candidate.chain === true,
  });
  if (validateNgRuleDraft(draft)) return null;
  return {
    ...normalizeValidNgRuleDraft(draft),
    id: candidate.id,
    enabled: candidate.enabled,
    createdAt: candidate.createdAt,
  };
}

/** 任意の配列から保存可能なNGルールだけを正規化する。 */
export function normalizeNgRules(value: unknown): NgRule[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, MAX_NG_RULES).flatMap((item) => {
    const rule = normalizeRule(item);
    return rule ? [rule] : [];
  });
}

/** 全NGルールを移行可能なJSON文字列へ変換する。 */
export function serializeNgRules(rules: readonly NgRule[]): string {
  const payload: NgRulesExport = {
    format: "ole-board-browser-ng-rules",
    version: EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    rules: [...rules],
  };
  return JSON.stringify(payload, null, 2);
}

/** エクスポートJSONを検証し、取り込めるNGルールを返す。 */
export function parseNgRulesExport(value: string): NgRule[] {
  if (value.length > MAX_IMPORT_LENGTH) throw new Error("NG設定ファイルが大きすぎます");
  let parsed: unknown;
  try {
    parsed = JSON.parse(value) as unknown;
  } catch {
    throw new Error("JSONファイルを読み取れませんでした");
  }
  if (!parsed || typeof parsed !== "object") throw new Error("NG設定ファイルの形式が不正です");
  const payload = parsed as Partial<NgRulesExport>;
  if (payload.format !== "ole-board-browser-ng-rules" || payload.version !== EXPORT_VERSION) {
    throw new Error("対応していないNG設定ファイルです");
  }
  if (!Array.isArray(payload.rules) || payload.rules.length > MAX_NG_RULES) {
    throw new Error("NGルールの件数が不正です");
  }
  const rules = payload.rules.map(normalizeRule);
  if (rules.some((rule) => rule === null)) throw new Error("不正なNGルールが含まれています");
  return rules as NgRule[];
}

/** 既存ルールを残し、同じIDのインポートルールだけを更新して結合する。 */
export function mergeNgRules(current: readonly NgRule[], imported: readonly NgRule[]): NgRule[] {
  const merged = new Map(current.map((rule) => [rule.id, rule]));
  for (const rule of imported) merged.set(rule.id, rule);
  return [...merged.values()].slice(0, MAX_NG_RULES);
}
