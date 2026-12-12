/** 大量の通常文字列NGをUTF-16の索引でまとめて照合し、ルール順と連鎖を保持する。 */
import type { NgMatch } from "./ngRules";

/** コンパイル済みの純粋な判定と、元のルール位置。nullのpatternは正規表現。 */
export type IndexedNgRule = {
  order: number;
  pattern: string | null;
  test: (value: string) => boolean;
  match: Pick<NgMatch, "displayMode" | "chain">;
};

/** 最初の完全非表示・最後のタップ表示と、全一致の連鎖状態。 */
export type NgSelection = { hide: number; reveal: number; chain: boolean };
/** 一度のNGモデル生成で許可する索引ノード数。複数の対象欄で共有する。 */
export type NgIndexBudget = { remaining: number };
type LiteralNode = NgSelection & { edges: Map<number, number>; failure: number };
type FieldMatcher = ((value: string) => NgSelection | null) & {
  /** 索引を維持したまま、前のモデルで読んだ名前・ID等だけを解放する。 */
  resetCachedValues?: () => void;
};
const MIN_INDEXED_PATTERNS = 16;
const MAX_CACHED_FIELD_VALUES = 256;

/** 一致がない状態を作る。 */
export function createNgSelection(): NgSelection {
  return { hide: -1, reveal: -1, chain: false };
}

/** 元のルール順を比較してtargetへ統合する。キャッシュ側のsourceは変更しない。 */
export function mergeNgSelection(target: NgSelection, source: Readonly<NgSelection>) {
  if (source.hide >= 0 && (target.hide < 0 || source.hide < target.hide)) target.hide = source.hide;
  if (source.reveal > target.reveal) target.reveal = source.reveal;
  target.chain ||= source.chain;
}

/** 初回一致時だけ集約を作り、名前・ID等のキャッシュ側の一致を変更せず統合する。 */
export function collectNgSelection(
  current: NgSelection | null,
  next: Readonly<NgSelection> | null,
): NgSelection | null {
  if (!next) return current;
  if (!current) return { hide: next.hide, reveal: next.reveal, chain: next.chain };
  mergeNgSelection(current, next);
  return current;
}

/** 1件の一致を元の優先順位へ集約する。 */
function selectRule(selection: NgSelection, entry: IndexedNgRule) {
  if (entry.match.displayMode === "hide") {
    if (selection.hide < 0 || entry.order < selection.hide) selection.hide = entry.order;
  } else if (entry.order > selection.reveal) selection.reveal = entry.order;
  selection.chain ||= entry.match.chain;
}

/** 少数ルールや索引の上限超過時は、余分な配列を作らず従来の部分一致を使う。 */
function createLinearLiteralMatcher(entries: readonly IndexedNgRule[]): FieldMatcher {
  return (value) => {
    const result = createNgSelection();
    for (const entry of entries) if (value.includes(entry.pattern ?? "")) selectRule(result, entry);
    return result.hide >= 0 || result.reveal >= 0 ? result : null;
  };
}

/** メモリー上限を消費して、文字の遷移先と集約した一致だけを持つノードを追加する。 */
function addLiteralNode(nodes: LiteralNode[], budget: NgIndexBudget) {
  if (budget.remaining <= 0) return -1;
  budget.remaining -= 1;
  nodes.push({ edges: new Map(), failure: 0, hide: -1, reveal: -1, chain: false });
  return nodes.length - 1;
}

/** 部分一致の開始位置を戻さず検索できるよう、失敗遷移と接尾辞の一致を幅優先で集約する。 */
function connectLiteralFailures(nodes: LiteralNode[]) {
  const queue = [0];
  for (let cursor = 0; cursor < queue.length; cursor += 1) {
    const index = queue[cursor];
    for (const [character, child] of nodes[index].edges) {
      let fallback = nodes[index].failure;
      while (fallback !== 0 && !nodes[fallback].edges.has(character)) fallback = nodes[fallback].failure;
      nodes[child].failure = index === 0 ? 0 : (nodes[fallback].edges.get(character) ?? 0);
      mergeNgSelection(nodes[child], nodes[nodes[child].failure]);
      queue.push(child);
    }
  }
}

/** 現在の文字で進めない場合は失敗遷移をたどり、同じ文字の部分一致候補を探す。 */
function advanceLiteralState(nodes: readonly LiteralNode[], state: number, character: number) {
  while (state !== 0 && !nodes[state].edges.has(character)) state = nodes[state].failure;
  return nodes[state].edges.get(character) ?? 0;
}

/** 全ルールが一致した場合と同じ優先順位・連鎖状態になったか判定する。 */
function isCompleteSelection(result: NgSelection, complete: Readonly<NgSelection>) {
  return result.hide === complete.hide && result.reveal === complete.reveal && result.chain === complete.chain;
}

/** includesと同じUTF-16単位で索引を走査する。重複・接尾辞の一致列は定数サイズへ集約する。 */
function scanLiterals(
  value: string,
  nodes: readonly LiteralNode[],
  starts: Uint8Array,
  complete: NgSelection,
  first: number,
) {
  let state = 0;
  const result = { hide: nodes[0].hide, reveal: nodes[0].reveal, chain: nodes[0].chain };
  for (let index = first; index < value.length; index += 1) {
    const character = value.charCodeAt(index);
    if (state === 0 && starts[character] === 0) continue;
    state = advanceLiteralState(nodes, state, character);
    const output = nodes[state];
    if (output.hide < 0 && output.reveal < 0) continue;
    mergeNgSelection(result, output);
    if (isCompleteSelection(result, complete)) break;
  }
  return result.hide >= 0 || result.reveal >= 0 ? result : null;
}

/** UTF-16の開始文字だけを組込み検索へ渡す。正規表現の記号も固定長のエスケープにする。 */
function createLiteralStartFinder(nodes: readonly LiteralNode[]): ((value: string) => number) | null {
  const characters = [...nodes[0].edges.keys()];
  if (characters.length === 1) {
    const character = String.fromCharCode(characters[0]);
    return (value) => value.indexOf(character);
  }
  // 巨大な文字クラスの準備を避け、種類が多い場合は既存の文字表を使う。
  if (characters.length === 0 || characters.length > 256) return null;
  const escaped = characters.map((character) => `\\u${character.toString(16).padStart(4, "0")}`).join("");
  // u/i/gフラグを付けず、includesと同じコード単位・大小区別・独立した検索を維持する。
  const expression = new RegExp(`[${escaped}]`);
  return (value) => value.search(expression);
}

/** 組込み検索で一致の開始文字がない本文を除き、候補がある部分だけを索引で走査する。 */
function createTrieScanner(nodes: LiteralNode[], complete: NgSelection): FieldMatcher {
  const starts = new Uint8Array(65_536);
  for (const character of nodes[0].edges.keys()) starts[character] = 1;
  const findStart = createLiteralStartFinder(nodes);
  return (value) => {
    const first = findStart ? findStart(value) : 0;
    if (first < 0) {
      const root = nodes[0];
      return root.hide >= 0 || root.reveal >= 0 ? { hide: root.hide, reveal: root.reveal, chain: root.chain } : null;
    }
    return scanLiterals(value, nodes, starts, complete, first);
  };
}

/** Aho-Corasick索引を作り、上限に達した場合は同じ意味の線形照合へ戻す。 */
function createLiteralMatcher(entries: readonly IndexedNgRule[], budget: NgIndexBudget): FieldMatcher {
  if (entries.length === 0) return () => null;
  if (entries.length < MIN_INDEXED_PATTERNS || budget.remaining === 0) return createLinearLiteralMatcher(entries);
  const nodes: LiteralNode[] = [];
  const complete = createNgSelection();
  addLiteralNode(nodes, budget);
  for (const entry of entries) {
    let state = 0;
    const pattern = entry.pattern ?? "";
    for (let index = 0; index < pattern.length; index += 1) {
      const character = pattern.charCodeAt(index);
      let next = nodes[state].edges.get(character);
      if (next === undefined) {
        next = addLiteralNode(nodes, budget);
        if (next < 0) return createLinearLiteralMatcher(entries);
        nodes[state].edges.set(character, next);
      }
      state = next;
    }
    selectRule(nodes[state], entry);
    selectRule(complete, entry);
  }
  connectLiteralFailures(nodes);
  return createTrieScanner(nodes, complete);
}

/**
 * 対象欄の通常文字列をまとめて検索し、正規表現は元のtest関数で判定する。
 * @param entries 元のルール順を保持した対象欄のルール。
 * @param budget 他の対象欄と共有する索引メモリー上限。
 * @param cacheValues 名前・ID等の繰り返し値だけを最大256件再利用する。本文では無効にする。
 * @returns 元の優先順位と連鎖状態を返す判定関数。
 */
export function createNgFieldMatcher(
  entries: readonly IndexedNgRule[],
  budget: NgIndexBudget,
  cacheValues: boolean,
): FieldMatcher {
  const literal = createLiteralMatcher(
    entries.filter((entry) => entry.pattern !== null),
    budget,
  );
  const expressions = entries.filter((entry) => entry.pattern === null);
  const match: FieldMatcher =
    expressions.length === 0
      ? literal
      : (value) => {
          const result = literal(value) ?? createNgSelection();
          for (const expression of expressions) if (expression.test(value)) selectRule(result, expression);
          return result.hide >= 0 || result.reveal >= 0 ? result : null;
        };
  if (!cacheValues) return match;
  const cache = new Map<string, NgSelection | null>();
  const cachedMatch: FieldMatcher = (value) => {
    if (cache.has(value)) return cache.get(value) ?? null;
    const result = match(value);
    if (cache.size < MAX_CACHED_FIELD_VALUES) cache.set(value, result);
    return result;
  };
  cachedMatch.resetCachedValues = () => cache.clear();
  return cachedMatch;
}
