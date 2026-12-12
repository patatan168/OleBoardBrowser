/** 板に適用するNGルールをコンパイルし、スレタイ・レス・連鎖を判定する。 */
import type { typeParseDat } from "@/functions/dat/parseDat";
import { filterArrayPreservingIdentity } from "../common/filterArrayPreservingIdentity.ts";
import { registerRuntimeMemoryCleanup } from "../common/runtimeMemoryCleanup.ts";
import { collectNgSelection, createNgFieldMatcher, type IndexedNgRule, type NgSelection } from "./ngMatcher";
import { type NgDisplayMode, type NgField, type NgMatch, type NgRule, normalizeNgBoardUrl } from "./ngRules";

const COMPILED_RULE_SOURCE = Symbol("compiled-ng-rule-source");

export type CompiledNgRule = {
  rule: NgRule;
  test: (value: string) => boolean;
  [COMPILED_RULE_SOURCE]?: {
    owner: CompiledNgRule;
    source: NgRule;
    test: (value: string) => boolean;
    literal: boolean;
    pattern: string;
  };
};

/** 板に適用される有効なNGルールを、繰り返し判定用の関数へコンパイルする。 */
export function compileNgRules(rules: readonly NgRule[], boardUrl: string): CompiledNgRule[] {
  const normalizedBoardUrl = normalizeNgBoardUrl(boardUrl);
  const compiledRules: CompiledNgRule[] = [];
  for (let index = 0, count = rules.length; index < count; index += 1) {
    if (!(index in rules)) continue;
    const rule = rules[index];
    if (!rule.enabled || (rule.scope === "board" && rule.boardUrl !== normalizedBoardUrl)) continue;
    const expressionPattern = rule.patternKind === "regex" ? rule.pattern : null;
    const expression = expressionPattern === null ? null : new RegExp(expressionPattern, "iu");
    const compiled: CompiledNgRule = {
      rule,
      test: expression ? (value: string) => expression.test(value) : (value: string) => value.includes(rule.pattern),
    };
    compiled[COMPILED_RULE_SOURCE] = {
      owner: compiled,
      source: rule,
      test: compiled.test,
      literal: expression === null,
      pattern: expressionPattern ?? "",
    };
    compiledRules.push(compiled);
  }
  return compiledRules;
}

type CompiledRuleSource = NonNullable<CompiledNgRule[typeof COMPILED_RULE_SOURCE]>;
type ResponseRuleSnapshot = {
  field: NgField;
  pattern: string;
  literal: boolean;
  displayMode: NgDisplayMode;
  chain: boolean;
};
type ResponseFieldMatcher = { field: NgField; match: ReturnType<typeof createNgFieldMatcher> };
let responseIndexCache: {
  rules: readonly (ResponseRuleSnapshot | null)[];
  matchers: readonly ResponseFieldMatcher[];
} | null = null;

/** 直近1構成の検索索引と繰り返し値を解放する。次回は現在のルールから再生成する。 */
export function clearNgRuleMatcherCache(): void {
  responseIndexCache = null;
}
registerRuntimeMemoryCleanup("ng-rule-matchers", clearNgRuleMatcherCache);

/** 独自testやコピーされたcompiled要素を除き、コンパイラーが作った純粋な判定だけを返す。 */
function getCompiledRuleSource(compiled: CompiledNgRule): CompiledRuleSource | null {
  const source = compiled[COMPILED_RULE_SOURCE];
  return source && source.owner === compiled && source.test === compiled.test ? source : null;
}

/** 通常文字列は現在の元ルール、正規表現はコンパイル時の式を使う。 */
function getCompiledRulePattern(source: CompiledRuleSource): string {
  return source.literal ? source.source.pattern : source.pattern;
}

/** 元のルールが後で変更されても、保持済み索引の設定値を混同しないよう値だけを保存する。 */
function snapshotResponseRules(rules: readonly CompiledNgRule[]): (ResponseRuleSnapshot | null)[] | null {
  const snapshots: (ResponseRuleSnapshot | null)[] = [];
  for (const compiled of rules) {
    if (compiled.rule.field === "title") {
      snapshots.push(null);
      continue;
    }
    const source = getCompiledRuleSource(compiled);
    if (!source) return null;
    snapshots.push({
      field: compiled.rule.field,
      pattern: getCompiledRulePattern(source),
      literal: source.literal,
      displayMode: compiled.rule.displayMode,
      chain: compiled.rule.chain,
    });
  }
  return snapshots;
}

/** 判定に使う全条件を比較し、IDだけの違いは呼出元の現在のルールへ解決する。 */
function matchesResponseRuleSnapshot(compiled: CompiledNgRule, snapshot: ResponseRuleSnapshot | null): boolean {
  if (snapshot === null) return compiled.rule.field === "title";
  const source = getCompiledRuleSource(compiled);
  return (
    source !== null &&
    compiled.rule.field === snapshot.field &&
    source.literal === snapshot.literal &&
    getCompiledRulePattern(source) === snapshot.pattern &&
    compiled.rule.displayMode === snapshot.displayMode &&
    compiled.rule.chain === snapshot.chain
  );
}

/** 適用順も含めて同一の設定か確認する。レスや安価の結果は再利用対象にしない。 */
function canReuseResponseIndex(
  rules: readonly CompiledNgRule[],
  snapshots: readonly (ResponseRuleSnapshot | null)[],
): boolean {
  if (rules.length !== snapshots.length) return false;
  return rules.every((compiled, index) => matchesResponseRuleSnapshot(compiled, snapshots[index]));
}

/** 現在のルール値を欄別へ分け、任意のtest関数がある場合は索引化しない。 */
function indexNgRules(rules: readonly CompiledNgRule[], titleOnly: boolean) {
  const fields = new Map<NgField, IndexedNgRule[]>();
  for (let order = 0; order < rules.length; order += 1) {
    const compiled = rules[order];
    if ((compiled.rule.field === "title") !== titleOnly) continue;
    const source = getCompiledRuleSource(compiled);
    if (!source) return null;
    const entries = fields.get(compiled.rule.field) ?? [];
    entries.push({
      order,
      pattern: source.literal ? source.source.pattern : null,
      test: compiled.test,
      match: { displayMode: compiled.rule.displayMode, chain: compiled.rule.chain },
    });
    fields.set(compiled.rule.field, entries);
  }
  return fields;
}

/** 直近の同じ設定なら索引を再利用し、変更時だけ既存のメモリー上限内で作り直す。 */
function getResponseFieldMatchers(rules: readonly CompiledNgRule[]): readonly ResponseFieldMatcher[] | null {
  const cached = responseIndexCache;
  if (cached && canReuseResponseIndex(rules, cached.rules)) {
    for (const { match } of cached.matchers) match.resetCachedValues?.();
    return cached.matchers;
  }
  const fields = indexNgRules(rules, false);
  if (!fields) return null;
  const snapshots = snapshotResponseRules(rules);
  if (!snapshots) return null;
  const budget = { remaining: 65_536 };
  const matchers = [...fields].map(([field, entries]) => ({
    field,
    match: createNgFieldMatcher(entries, budget, field !== "body"),
  }));
  responseIndexCache = { rules: snapshots, matchers };
  return matchers;
}

/** 大きいルール列の直接NGだけを索引化する。連鎖NGは毎回投稿順で再計算する。 */
function createIndexedResponseMatcher(rules: readonly CompiledNgRule[], responseCount: number) {
  // 少数レスでは索引作成が照合より重くなるため、従来の直接照合を維持する。
  if (rules.length < 16 || responseCount < 16) return null;
  const matchers = getResponseFieldMatchers(rules);
  if (!matchers) return null;
  return (response: typeParseDat): NgMatch | null => {
    let result: NgSelection | null = null;
    for (const { field, match } of matchers) {
      const value = field === "name" ? response.name || "名無しさん" : response[field as Exclude<NgField, "title">];
      result = collectNgSelection(result, match(value));
      if (field !== "id") continue;
      result = collectNgSelection(result, match(response.secondaryId));
    }
    if (!result) return null;
    const order = result.hide >= 0 ? result.hide : result.reveal;
    return order < 0
      ? null
      : { displayMode: rules[order].rule.displayMode, ruleId: rules[order].rule.id, chain: result.chain };
  };
}

/**
 * スレッド一覧全体で共有するスレタイNG判定を作る。
 * @param rules 現在の板へ適用するコンパイル済みルール。
 * @returns 一致するとtrueになる判定関数。ルール変更時は作り直す。
 */
export function createNgThreadTitleMatcher(rules: readonly CompiledNgRule[]): (title: string) => boolean {
  const fields = indexNgRules(rules, true);
  if (!fields) return (title) => matchesNgThreadTitle(title, rules);
  const entries = fields.get("title");
  if (!entries?.length) return () => false;
  const match = createNgFieldMatcher(entries, { remaining: 65_536 }, true);
  return (title) => match(title) !== null;
}

/** コンパイル済みルールをレスへ適用し、最も強い表示方法を返す。 */
export function matchNgResponse(response: typeParseDat, rules: readonly CompiledNgRule[]): NgMatch | null {
  let strongestMatch: NgMatch | null = null;
  let chain = false;
  for (const compiled of rules) {
    if (compiled.rule.field === "title") continue;
    const values =
      compiled.rule.field === "name"
        ? [response.name || "名無しさん"]
        : compiled.rule.field === "id"
          ? [response.id, response.secondaryId]
          : [response[compiled.rule.field]];
    if (!values.some((value) => compiled.test(value))) continue;
    chain ||= compiled.rule.chain;
    if (strongestMatch?.displayMode === "hide") continue;
    strongestMatch = {
      displayMode: compiled.rule.displayMode,
      ruleId: compiled.rule.id,
      chain: compiled.rule.chain,
    };
  }
  return strongestMatch ? { ...strongestMatch, chain } : null;
}

/**
 * スレッドタイトルに一致する有効なスレタイNGがあるか判定する。
 * @param title 判定するスレッドタイトル。
 * @param rules 現在の板へ適用するコンパイル済みルール。
 * @returns 一つでも一致した場合はtrue。
 */
export function matchesNgThreadTitle(title: string, rules: readonly CompiledNgRule[]): boolean {
  return rules.some((compiled) => compiled.rule.field === "title" && compiled.test(title));
}

/** 2つのNG判定を、完全非表示を優先しつつ連鎖状態を維持して統合する。 */
function mergeNgMatches(current: NgMatch | null, candidate: NgMatch | null): NgMatch | null {
  if (!current) return candidate;
  if (!candidate) return current;
  const strongest = candidate.displayMode === "hide" && current.displayMode !== "hide" ? candidate : current;
  return { ...strongest, chain: current.chain || candidate.chain };
}

/**
 * レス一覧へ直接NGと連鎖NGを適用し、レス番号ごとの最終的な表示方法を返す。
 *
 * @remarks 連鎖元が複数ある場合は完全非表示を優先し、連鎖したレスへの返信にも再帰的に伝播する。
 * @param responses - 投稿順に並んだレス一覧。
 * @param rules - 現在の板へ適用するコンパイル済みルール。
 * @returns レス番号をキーとするNG判定。
 */
export function createNgMatchesByIndex(
  responses: readonly typeParseDat[],
  rules: readonly CompiledNgRule[],
): Map<number, NgMatch> {
  const matches = new Map<number, NgMatch>();
  if (responses.length === 0) return matches;
  if (!rules.some((compiled) => compiled.rule.field !== "title")) {
    clearNgRuleMatcherCache();
    return matches;
  }
  const matchResponse =
    createIndexedResponseMatcher(rules, responses.length) ??
    ((response: typeParseDat) => matchNgResponse(response, rules));
  let hasChainSource = false;

  for (const response of responses) {
    const directMatch = matchResponse(response);
    let inheritedMatch: NgMatch | null = null;
    if (hasChainSource) {
      for (const referencedIndex of response.anchorTargets ?? []) {
        if (!(referencedIndex < response.index)) continue;
        const sourceMatch = matches.get(referencedIndex);
        if (!sourceMatch?.chain) continue;
        inheritedMatch = mergeNgMatches(inheritedMatch, sourceMatch);
      }
    }

    const match = mergeNgMatches(directMatch, inheritedMatch);
    if (!match) continue;
    matches.set(response.index, match);
    hasChainSource ||= match.chain;
  }

  return matches;
}

/**
 * 指定したNG表示方法のレスを除外し、除外なしなら元の配列を再利用する。
 * @param responses NG適用前のレス列。
 * @param matches レス番号ごとのNG判定。
 * @param mode 除外する表示方法。
 * @param revealed タップして表示済みのレス番号。完全非表示には適用しない。
 * @returns 投稿順を維持した表示・集計対象のレス列。
 */
export function filterNgResponses<T extends Pick<typeParseDat, "index">>(
  responses: T[],
  matches: ReadonlyMap<number, NgMatch>,
  mode: NgDisplayMode,
  revealed?: ReadonlySet<number>,
): T[] {
  if (matches.size === 0) return responses;
  return filterArrayPreservingIdentity(
    responses,
    (item) =>
      matches.get(item.index)?.displayMode !== mode || (mode === "tap-to-reveal" && revealed?.has(item.index) === true),
  );
}
