import type { typeParseDat } from "@/functions/dat/parseDat";
import { isResponseHeaderLayoutHint, reuseResponseHeaderLayoutHint } from "../common/responseTextMetrics.ts";
import { isMediaLayoutHint } from "../media/mediaUrl.ts";

const LEGACY_STORED_THREAD_POST_ROW_LENGTH = 14;
const STORED_THREAD_POST_ROW_LENGTH_V3 = 16;
const STORED_THREAD_POST_ROW_LENGTH = 17;

export type StoredThreadPostRow = readonly [
  index: number,
  name: string,
  mail: string,
  body: string,
  date: string,
  id: string,
  secondaryId: string,
  hash: string,
  wacchoi: string,
  donguri: string,
  bodyHasUrlScheme: 0 | 1 | null,
  bodyLayoutHint: Exclude<typeParseDat["bodyLayoutHint"], undefined> | null,
  anchorTargets: Exclude<typeParseDat["anchorTargets"], undefined> | 0,
  negativeWarningTargets: Exclude<typeParseDat["negativeWarningTargets"], undefined> | 0,
  headerLayoutHint: Exclude<typeParseDat["headerLayoutHint"], undefined> | null,
  mediaLayoutHint: Exclude<typeParseDat["mediaLayoutHint"], undefined> | null,
  nameIndexName: Exclude<typeParseDat["nameIndexName"], undefined> | null,
];

const isOptionalTargets = (targets: unknown) =>
  targets === undefined ||
  targets === null ||
  (Array.isArray(targets) && targets.every((target) => Number.isSafeInteger(target) && target > 0));

const isOptionalBodyLayoutHint = (hint: unknown) =>
  hint === undefined ||
  (typeof hint === "number" && Number.isFinite(hint) && hint >= 0) ||
  (Array.isArray(hint) && hint.every((width) => typeof width === "number" && Number.isFinite(width) && width >= 0));

/** 端末キャッシュの解析済みレスを本文再走査なしで安全に再利用できるか判定する。 */
function isStoredPost(value: unknown): value is typeParseDat {
  if (!value || typeof value !== "object") return false;
  const post = value as Partial<typeParseDat>;
  return (
    Number.isSafeInteger(post.index) &&
    (post.index ?? 0) > 0 &&
    typeof post.name === "string" &&
    (post.nameIndexName === undefined || typeof post.nameIndexName === "string") &&
    typeof post.mail === "string" &&
    typeof post.body === "string" &&
    (post.bodyHasUrlScheme === undefined || typeof post.bodyHasUrlScheme === "boolean") &&
    typeof post.date === "string" &&
    typeof post.id === "string" &&
    typeof post.secondaryId === "string" &&
    typeof post.hash === "string" &&
    typeof post.wacchoi === "string" &&
    typeof post.donguri === "string" &&
    isOptionalBodyLayoutHint(post.bodyLayoutHint) &&
    (post.headerLayoutHint === undefined || isResponseHeaderLayoutHint(post.headerLayoutHint)) &&
    (post.mediaLayoutHint === undefined || isMediaLayoutHint(post.mediaLayoutHint)) &&
    isOptionalTargets(post.anchorTargets) &&
    isOptionalTargets(post.negativeWarningTargets)
  );
}

/**
 * 保存値から検証済みの解析済みレスだけを取り出す。
 * @param value JSONから復元した候補値。
 * @returns 全レスが現形式なら配列、破損・旧形式ならundefined。
 */
export function normalizeStoredPosts(value: unknown): typeParseDat[] | undefined {
  return Array.isArray(value) && value.every(isStoredPost) ? value : undefined;
}

/** 解析済みレスを、キー名を繰り返さない永続化用の固定順配列へ変換する。 */
export function encodeStoredPostRows(posts: readonly typeParseDat[]): StoredThreadPostRow[] {
  return posts.map((post) => [
    post.index,
    post.name,
    post.mail,
    post.body,
    post.date,
    post.id,
    post.secondaryId,
    post.hash,
    post.wacchoi,
    post.donguri,
    post.bodyHasUrlScheme === undefined ? null : post.bodyHasUrlScheme ? 1 : 0,
    post.bodyLayoutHint ?? null,
    post.anchorTargets === undefined ? 0 : post.anchorTargets,
    post.negativeWarningTargets === undefined ? 0 : post.negativeWarningTargets,
    post.headerLayoutHint ?? null,
    post.mediaLayoutHint ?? null,
    post.nameIndexName ?? null,
  ]);
}

/**
 * 検証済みの解析済みキャッシュ文字列へ、追加レスだけを直列化して連結する。
 * @param serializedCache JSON.stringifyで保存した現形式の解析済みキャッシュ。
 * @param storedRowCount 保存済み行数。
 * @param appendedPosts 末尾へ追加するレス。
 * @returns 連結済みJSON。不正な基底文字列の場合はnull。
 */
export function appendEncodedStoredPostRows(
  serializedCache: string,
  storedRowCount: number,
  appendedPosts: readonly typeParseDat[],
): string | null {
  if (!serializedCache.endsWith("]}") || !Number.isSafeInteger(storedRowCount) || storedRowCount < 0) return null;
  if (appendedPosts.length === 0) return serializedCache;
  const appendedRowsJson = JSON.stringify(encodeStoredPostRows(appendedPosts));
  return `${serializedCache.slice(0, -2)}${storedRowCount > 0 ? "," : ""}${appendedRowsJson.slice(1, -1)}]}`;
}

/**
 * 固定順配列が指定版の契約を満たす場合だけ、画面表示用のレスへ復元する。
 * @param value JSONから復元した固定順配列。
 * @param formatVersion 行の保存形式。
 * @param acceptInitialLayoutHints schema一致時だけ初期高さヒントを採用するか。
 * @returns 検証済みレス。破損時はundefined。
 */
export function normalizeStoredPostRows(
  value: unknown,
  formatVersion: 2 | 3 | 4 = 4,
  acceptInitialLayoutHints = true,
): typeParseDat[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const expectedRowLength =
    formatVersion === 2
      ? LEGACY_STORED_THREAD_POST_ROW_LENGTH
      : formatVersion === 3
        ? STORED_THREAD_POST_ROW_LENGTH_V3
        : STORED_THREAD_POST_ROW_LENGTH;
  const posts = new Array<typeParseDat>(value.length);
  for (let rowIndex = 0; rowIndex < value.length; rowIndex += 1) {
    const row = value[rowIndex];
    if (
      !Array.isArray(row) ||
      row.length !== expectedRowLength ||
      !Number.isSafeInteger(row[0]) ||
      row[0] <= 0 ||
      typeof row[1] !== "string" ||
      typeof row[2] !== "string" ||
      typeof row[3] !== "string" ||
      typeof row[4] !== "string" ||
      typeof row[5] !== "string" ||
      typeof row[6] !== "string" ||
      typeof row[7] !== "string" ||
      typeof row[8] !== "string" ||
      typeof row[9] !== "string" ||
      (row[10] !== 0 && row[10] !== 1 && row[10] !== null) ||
      (row[11] !== null && (row[11] === undefined || !isOptionalBodyLayoutHint(row[11]))) ||
      (row[12] !== 0 && (row[12] === undefined || !isOptionalTargets(row[12]))) ||
      (row[13] !== 0 && (row[13] === undefined || !isOptionalTargets(row[13]))) ||
      (formatVersion >= 3 && row[14] !== null && !isResponseHeaderLayoutHint(row[14])) ||
      (formatVersion >= 3 && row[15] !== null && !isMediaLayoutHint(row[15])) ||
      (formatVersion === 4 && row[16] !== null && typeof row[16] !== "string")
    ) {
      return undefined;
    }
    const post: typeParseDat = {
      index: row[0],
      name: row[1],
      mail: row[2],
      body: row[3],
      date: row[4],
      id: row[5],
      secondaryId: row[6],
      hash: row[7],
      wacchoi: row[8],
      donguri: row[9],
    };
    if (row[10] !== null) post.bodyHasUrlScheme = row[10] === 1;
    if (row[11] !== null) post.bodyLayoutHint = row[11];
    if (row[12] !== 0) post.anchorTargets = row[12];
    if (row[13] !== 0) post.negativeWarningTargets = row[13];
    if (formatVersion >= 3 && acceptInitialLayoutHints) {
      if (row[14] !== null)
        post.headerLayoutHint = reuseResponseHeaderLayoutHint(row[14], posts[rowIndex - 1]?.headerLayoutHint);
      if (row[15] !== null) post.mediaLayoutHint = row[15];
    }
    if (formatVersion === 4 && row[16] !== null) post.nameIndexName = row[16];
    posts[rowIndex] = post;
  }
  return posts;
}
