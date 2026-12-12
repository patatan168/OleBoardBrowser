const RANGE_SEPARATOR_PATTERN = /[-‐‑‒–—―~〜～]/u;
const LIST_SEPARATOR_PATTERN = /[,、]/u;
const MAX_ANCHOR_TARGETS = 1000;

/** 本文中で単一・複数・範囲安価を見つけるための正規表現ソース。 */
export const RESPONSE_ANCHOR_PATTERN_SOURCE = String.raw`>>\d+(?:[ \t]*[-‐‑‒–—―~〜～][ \t]*\d+)?(?:[ \t]*[,、][ \t]*\d+(?:[ \t]*[-‐‑‒–—―~〜～][ \t]*\d+)?)*`;

const EXACT_RESPONSE_ANCHOR_PATTERN = new RegExp(`^${RESPONSE_ANCHOR_PATTERN_SOURCE}$`, "u");
const GLOBAL_RESPONSE_ANCHOR_PATTERN = new RegExp(RESPONSE_ANCHOR_PATTERN_SOURCE, "gu");

/** 空白だけを挟んで連続する安価を、同じ行・複数行とも1つの操作対象として見つける正規表現ソース。 */
export const RESPONSE_ANCHOR_BLOCK_PATTERN_SOURCE = String.raw`${RESPONSE_ANCHOR_PATTERN_SOURCE}(?:(?:[ \t　]+|(?:[ \t　]*\r?\n)+[ \t　]*)${RESPONSE_ANCHOR_PATTERN_SOURCE})*`;

/** 重複を除きながらレス番号を上限件数まで追加する。 */
function appendTarget(targets: number[], seen: Set<number>, target: number) {
  if (!Number.isSafeInteger(target) || target <= 0 || seen.has(target) || targets.length >= MAX_ANCHOR_TARGETS) return;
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
function appendResponseAnchorTargets(anchorText: string, targets: number[], seen: Set<number>) {
  if (isSimpleResponseAnchor(anchorText)) {
    appendTarget(targets, seen, Number(anchorText.slice(2)));
    return;
  }

  const segments = anchorText.slice(2).split(LIST_SEPARATOR_PATTERN);
  for (const segment of segments) {
    const bounds = segment.split(RANGE_SEPARATOR_PATTERN).map((value) => Number(value.trim()));
    const start = bounds[0];
    const end = bounds[1];
    if (start === undefined || !Number.isSafeInteger(start) || start <= 0) continue;
    if (end === undefined) {
      appendTarget(targets, seen, start);
      continue;
    }
    if (!Number.isSafeInteger(end) || end <= 0) continue;
    const direction = start <= end ? 1 : -1;
    for (let target = start; direction > 0 ? target <= end : target >= end; target += direction) {
      appendTarget(targets, seen, target);
      if (targets.length >= MAX_ANCHOR_TARGETS) return;
    }
  }
}

/**
 * 表示用安価文字列を、参照先レス番号の配列へ展開する。
 *
 * @param anchorText - `>>11`、`>>11,13`、`>>11-15`などの安価文字列。
 * @returns 出現順で重複を除いたレス番号。範囲は両端を含む。
 */
export function parseResponseAnchorTargets(anchorText: string): number[] {
  if (!EXACT_RESPONSE_ANCHOR_PATTERN.test(anchorText)) return [];

  const targets: number[] = [];
  const seen = new Set<number>();
  appendResponseAnchorTargets(anchorText, targets, seen);
  return targets;
}

/**
 * 本文に含まれる全安価を解析し、参照先レス番号をまとめる。
 *
 * @param body - 解析対象のレス本文。
 * @returns 本文での出現順に重複を除いた参照先レス番号。
 */
export function extractResponseAnchorTargets(body: string): number[] {
  if (!body.includes(">>")) return [];
  const targets: number[] = [];
  const seen = new Set<number>();
  for (const match of body.matchAll(GLOBAL_RESPONSE_ANCHOR_PATTERN)) {
    appendResponseAnchorTargets(match[0], targets, seen);
    if (targets.length >= MAX_ANCHOR_TARGETS) break;
  }
  return targets;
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

/**
 * 各レスの安価先から、参照先ごとの返信レス番号を逆引きする。
 *
 * @param responseIndexes - スレッド内に存在するレス番号。
 * @param targetsByResponse - 返信レス番号をキーとする安価先一覧。
 * @param existingIndexes - 同じレス番号から作成済みの集合があれば再利用する。
 * @returns 参照先レス番号をキー、本文中で参照しているレス番号を値とする対応表。
 */
export function createResponseAnchorSourceIndexes(
  responseIndexes: Iterable<number>,
  targetsByResponse: ReadonlyMap<number, readonly number[]>,
  existingIndexes?: Pick<ReadonlySet<number>, "has">,
): Map<number, readonly number[]> {
  const sourceIndexes = existingIndexes ? responseIndexes : [...responseIndexes];
  const knownIndexes = existingIndexes ?? new Set(sourceIndexes);
  const sourcesByTarget = new Map<number, number[]>();

  for (const sourceIndex of sourceIndexes) {
    for (const targetIndex of targetsByResponse.get(sourceIndex) ?? []) {
      if (targetIndex === sourceIndex || !knownIndexes.has(targetIndex)) continue;
      const sources = sourcesByTarget.get(targetIndex) ?? [];
      sources.push(sourceIndex);
      sourcesByTarget.set(targetIndex, sources);
    }
  }

  return sourcesByTarget;
}
