const RANGE_SEPARATORS = "-‐‑‒–—―~〜～";
const RANGE_SEPARATOR_PATTERN = new RegExp(`[${RANGE_SEPARATORS}]`, "u");
const LIST_SEPARATORS = ",、";
const LIST_SEPARATOR_PATTERN = new RegExp(`[${LIST_SEPARATORS}]`, "u");
export const DEFAULT_ANCHOR_TARGET_LIMIT = 10;
export const MIN_ANCHOR_TARGET_LIMIT = 5;
/** 制限を解除しても、異常に大きな安価は有限の件数まで展開する。 */
export const MAX_ANCHOR_TARGETS = 4000;

/** 旧キャッシュも含め、返信先が複数になり得る本文を絞り込む。 */
export function mayHaveMultipleAnchorTargets(body: string) {
  const first = body.indexOf(">>");
  if (first < 0) return false;
  if (body.includes(">>", first + 1)) return true;
  // URLや地の文のハイフン・読点は安価の区切りにはならない。
  let offset = first + 2;
  while (offset < body.length) {
    const digit = body.charCodeAt(offset) - 48;
    if (digit < 0 || digit > 9) break;
    offset++;
  }
  while (body[offset] === " " || body[offset] === "\t") offset++;
  const separator = body[offset];
  return !!separator && (LIST_SEPARATORS.includes(separator) || RANGE_SEPARATORS.includes(separator));
}

/** 本文中で単一・複数・範囲安価を見つけるための正規表現ソース。 */
const ANCHOR_SEGMENT_SOURCE = String.raw`\d+(?:[ \t]*[${RANGE_SEPARATORS}][ \t]*\d+)?`;
export const RESPONSE_ANCHOR_PATTERN_SOURCE = String.raw`>>${ANCHOR_SEGMENT_SOURCE}(?:[ \t]*[${LIST_SEPARATORS}][ \t]*${ANCHOR_SEGMENT_SOURCE})*`;

const EXACT_RESPONSE_ANCHOR_PATTERN = new RegExp(`^${RESPONSE_ANCHOR_PATTERN_SOURCE}$`, "u");
const GLOBAL_RESPONSE_ANCHOR_PATTERN = new RegExp(RESPONSE_ANCHOR_PATTERN_SOURCE, "gu");

/** 空白だけを挟んで連続する安価を、同じ行・複数行とも1つの操作対象として見つける正規表現ソース。 */
export const RESPONSE_ANCHOR_BLOCK_PATTERN_SOURCE = String.raw`${RESPONSE_ANCHOR_PATTERN_SOURCE}(?:(?:[ \t　]+|(?:[ \t　]*\r?\n)+[ \t　]*)${RESPONSE_ANCHOR_PATTERN_SOURCE})*`;

/** 重複を除きながらレス番号を上限件数まで追加する。 */
function appendTarget(targets: number[], seen: Set<number>, target: number) {
  if (!Number.isSafeInteger(target) || target <= 0 || seen.has(target)) return;
  seen.add(target);
  targets.push(target);
}

/** 単一番号の安価かを文字コードだけで判定し、区切り解析用の一時値を作らない。 */
function isSimpleResponseAnchor(anchorText: string) {
  if (anchorText.length <= 2) return false;
  for (let index = 2; index < anchorText.length; index += 1) {
    const code = anchorText.charCodeAt(index);
    if (code < 48 || code > 57) return false;
  }
  return true;
}

/** 検証済みの安価を既存の重複除去Setへ直接展開する。 */
function appendResponseAnchorTargets(anchorText: string, targets: number[], seen: Set<number>, stopAt: number) {
  if (isSimpleResponseAnchor(anchorText)) {
    appendTarget(targets, seen, Number(anchorText.slice(2)));
    return;
  }

  for (const segment of anchorText.slice(2).split(LIST_SEPARATOR_PATTERN)) {
    const separator = segment.search(RANGE_SEPARATOR_PATTERN);
    if (separator < 0) {
      appendTarget(targets, seen, Number(segment));
      if (targets.length >= stopAt) return;
      continue;
    }
    const start = Number(segment.slice(0, separator));
    const end = Number(segment.slice(separator + 1));
    if (!Number.isSafeInteger(start) || start <= 0 || !Number.isSafeInteger(end) || end <= 0) continue;
    const direction = start <= end ? 1 : -1;
    for (let target = start; direction > 0 ? target <= end : target >= end; target += direction) {
      appendTarget(targets, seen, target);
      if (targets.length >= stopAt) return;
    }
  }
}

/**
 * 単独の安価の1〜2番号を直接読み取る。
 * @returns 番号列、件数超過ならnull、範囲など共通解析が必要ならundefined。
 */
function readSimpleTargets(body: string, start: number, limit: number): number[] | null | undefined {
  let first = 0;
  let offset = start;
  while (true) {
    const digitStart = offset;
    let value = 0;
    while (offset < body.length) {
      const digit = body.charCodeAt(offset) - 48;
      if (digit < 0 || digit > 9) break;
      value = value * 10 + digit;
      offset++;
    }
    if (offset === digitStart || value <= 0 || !Number.isSafeInteger(value)) return undefined;
    while (body[offset] === " " || body[offset] === "\t") offset++;
    const separator = body[offset];
    if (separator && LIST_SEPARATORS.includes(separator)) {
      if (first) return undefined;
      first = value;
      offset++;
      while (body[offset] === " " || body[offset] === "\t") offset++;
      continue;
    }
    if (separator && RANGE_SEPARATORS.includes(separator)) return undefined;
    if (!first || first === value) return [value];
    return limit > 0 && limit < 2 ? null : [first, value];
  }
}

/** 重複を除いた返信先が上限を超えたら、その時点で全安価を無効とする。 */
function collectAnchorTargets(body: string, limit: number): number[] | null {
  const first = body.indexOf(">>");
  if (first < 0) return [];
  if (!body.includes(">>", first + 2)) {
    const simple = readSimpleTargets(body, first + 2, limit);
    if (simple !== undefined) return simple;
  }
  GLOBAL_RESPONSE_ANCHOR_PATTERN.lastIndex = first;
  let match = GLOBAL_RESPONSE_ANCHOR_PATTERN.exec(body);
  if (!match) return [];
  const targets: number[] = [];
  const seen = new Set<number>();
  const stopAt = limit > 0 ? limit + 1 : MAX_ANCHOR_TARGETS;
  do {
    appendResponseAnchorTargets(match[0], targets, seen, stopAt);
    if (targets.length >= stopAt) return limit > 0 ? null : targets;
    match = GLOBAL_RESPONSE_ANCHOR_PATTERN.exec(body);
  } while (match);
  return targets;
}

/** 省略や分割の前に、レス本文全体でリンクを無効にするか判定する。 */
export function shouldIgnoreResponseAnchors(body: string, limit = DEFAULT_ANCHOR_TARGET_LIMIT) {
  return limit > 0 && mayHaveMultipleAnchorTargets(body) && collectAnchorTargets(body, limit) === null;
}

/** 完全一致した単一・複数・範囲安価を出現順で展開する。 */
export function parseResponseAnchorTargets(anchorText: string, limit = DEFAULT_ANCHOR_TARGET_LIMIT): number[] {
  return EXACT_RESPONSE_ANCHOR_PATTERN.test(anchorText) ? extractResponseAnchorTargets(anchorText, limit) : [];
}

/** 本文中の参照先を重複なく集計する。上限0は利用者設定による除外を行わない。 */
export function extractResponseAnchorTargets(body: string, limit = DEFAULT_ANCHOR_TARGET_LIMIT): number[] {
  return collectAnchorTargets(body, limit) ?? [];
}

/**
 * DAT解析時の安価結果を優先し、旧キャッシュだけ本文から解析する。
 * @param body 旧キャッシュ時に走査するレス本文。
 * @param analyzedTargets DAT解析時に保存した安価先。nullは安価なし。
 * @returns 再利用または解析した安価先。
 */
export function resolveResponseAnchorTargets(
  body: string,
  analyzedTargets?: readonly number[] | null,
): readonly number[] {
  return analyzedTargets === undefined ? extractResponseAnchorTargets(body) : (analyzedTargets ?? []);
}

type ResponseAnchorItem = Readonly<{
  index: number;
  body: string;
  anchorTargets?: readonly number[] | null;
}>;

/**
 * DAT解析済みの安価情報を優先し、指定レスのいずれかへ返信しているレス番号を抽出する。
 * @param items 判定対象のレス一覧。
 * @param targetIndexes 返信先として扱うレス番号。
 * @returns 指定レスを一件以上参照しているレス番号。
 */
export function findResponseIndexesReferringToTargets(
  items: readonly ResponseAnchorItem[],
  targetIndexes: ReadonlySet<number>,
): Set<number> {
  const responseIndexes = new Set<number>();
  if (targetIndexes.size === 0) return responseIndexes;

  for (const item of items) {
    const targets = resolveResponseAnchorTargets(item.body, item.anchorTargets);
    if (targets.some((target) => targetIndexes.has(target))) responseIndexes.add(item.index);
  }
  return responseIndexes;
}

/** 連番では配列、欠番のあるレス列では Map を使える返信の逆引き。 */
export type ResponseSources = {
  get(target: number): number | number[] | undefined;
  set(target: number, sources: number | number[]): void;
};

/** 表示対象内の最大の過去番号を優先し、なければ最大の未来番号を返す。ポップアップ用の逆引きも同じ走査で作る。 */
export function indexResponseAnchors(
  index: number,
  targets: readonly number[],
  existing: Pick<ReadonlySet<number>, "has">,
  sourcesByTarget?: ResponseSources,
): number | undefined {
  let past: number | undefined;
  let future: number | undefined;
  for (let i = 0; i < targets.length; i++) {
    const target = targets[i];
    if (target === index || !existing.has(target)) continue;
    if (sourcesByTarget) {
      const sources = sourcesByTarget.get(target);
      // 返信が1件の間は配列を作らず、枝分かれした時だけ配列へ移す。
      if (sources === undefined) sourcesByTarget.set(target, index);
      else if (typeof sources === "number") sourcesByTarget.set(target, [sources, index]);
      else sources.push(index);
    }
    if (target < index) {
      if (past === undefined || target > past) past = target;
    } else if (future === undefined || target > future) future = target;
  }
  return past ?? future;
}
