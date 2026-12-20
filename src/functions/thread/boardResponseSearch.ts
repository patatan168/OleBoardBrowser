/** 板内のDATを走査し、検索結果に必要なレス情報を返す。 */
import {
  createSearchQueryMatcher,
  createSearchTermsMatcher,
  getSearchQueryTerms,
} from "@/functions/common/searchQuery";
import { runDatParseScheduled } from "@/functions/dat/datParseScheduler";
import { fetchDat } from "@/functions/dat/fetchDat";
import { type DatResponseSearchFields, type DatSearchIdentity, searchDatResponses } from "@/functions/dat/parseDat";
import type { Thread } from "@/functions/thread/fetchThreads";
import { loadThreadCache } from "@/functions/thread/threadCache";

export type BoardResponseSearchField = "all" | "body" | "name" | "id" | "wacchoi";

export type BoardResponseSearchResult = {
  thread: Thread;
  response: DatResponseSearchFields;
};

export type BoardResponseSearchProgress = {
  completedThreadCount: number;
  failedThreadCount: number;
  totalThreadCount: number;
};

type SearchOptions = {
  threads: readonly Thread[];
  query: string;
  field: BoardResponseSearchField;
  orMode: boolean;
  regexMode: boolean;
  signal?: AbortSignal;
  isCancelled?: () => boolean;
  onMatches?: (matches: readonly BoardResponseSearchResult[]) => void;
  onProgress?: (progress: BoardResponseSearchProgress) => void;
};

const SEARCH_CONCURRENCY = 4;
// 小文字化で生成・変更されない文字だけの検索語は、本文をそのまま照合できる。
const UNCASED_SEARCH_TERM = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー0-9 ]+$/u;
/** 板内検索全体で表示するレス数の上限。 */
export const MAX_BOARD_RESPONSE_SEARCH_RESULTS = 500;

/** ID入力に付いた表示用の接頭辞を除去する。 */
function normalizeIdQuery(query: string) {
  return query.trim().replace(/^ID:/i, "").toLowerCase();
}

/** ワッチョイ入力を囲む括弧と表示用接頭辞を除去する。 */
function normalizeWacchoiQuery(query: string) {
  return query
    .trim()
    .replace(/^\((.*)\)$/u, "$1")
    .replace(/^ﾜｯﾁｮｲ[:：]?\s*/iu, "")
    .toLowerCase();
}

/**
 * 横断検索の入力から、結果表示でマーカーを付ける文字列を作る。
 * @param query 利用者が入力した検索語。
 * @param field 検索対象の欄。
 * @returns IDやワッチョイの表示用接頭辞を除いた検索語。
 */
export function getBoardResponseSearchHighlightQuery(
  query: string,
  field: BoardResponseSearchField,
  regexMode = false,
) {
  if (regexMode) return query.trim();
  const terms = getSearchQueryTerms(query);
  if (field === "id") return terms.map(normalizeIdQuery).filter(Boolean).join(" ");
  if (field === "wacchoi") return terms.map(normalizeWacchoiQuery).filter(Boolean).join(" ");
  return terms.join(" ");
}

/**
 * レスが指定した検索欄と検索語に一致するか判定する。
 * @param response 判定対象の解析済みレス。
 * @param query 利用者が入力した検索語。
 * @param field 検索対象の欄。
 * @param orMode trueならOR、falseならAND条件として扱う。
 * @param regexMode trueなら入力全体を正規表現として扱う。
 * @returns 一致する場合はtrue。
 */
export function matchesBoardResponse(
  response: DatResponseSearchFields,
  query: string,
  field: BoardResponseSearchField,
  orMode: boolean,
  regexMode = false,
) {
  return createBoardResponseMatcher(query, field, orMode, regexMode)(response);
}

/** 本文検索の条件を準備し、DAT解析の途中で整形済み本文へ適用できるようにする。 */
function createBoardBodyMatcher(query: string, orMode: boolean, regexMode: boolean) {
  if (regexMode) return createSearchQueryMatcher(query, false, true);
  const terms = getSearchQueryTerms(query);
  if (terms.length === 0) return () => false;
  const matches = createSearchTermsMatcher(terms, orMode);
  if (terms.every((term) => UNCASED_SEARCH_TERM.test(term))) return matches;
  return (body: string) => matches(body.toLowerCase());
}

/** 名前・ID・ワッチョイだけで判定を完了し、一致しないレスの本文整形を省く。 */
function createBoardIdentityMatcher(
  query: string,
  field: "name" | "id" | "wacchoi",
  orMode: boolean,
  regexMode: boolean,
): (identity: DatSearchIdentity) => boolean {
  if (regexMode) {
    const matches = createSearchQueryMatcher(query, false, true);
    if (field === "id") return (response) => matches(response.id) || matches(response.secondaryId);
    return (response) => matches(response[field]);
  }
  const terms = getSearchQueryTerms(query);
  if (field === "id") {
    const ids = terms.map(normalizeIdQuery).filter(Boolean);
    if (ids.length === 0) return () => false;
    return (response) => {
      const primary = response.id.toLowerCase();
      const secondary = response.secondaryId.toLowerCase();
      const matches = (term: string) => primary === term || secondary === term;
      return orMode ? ids.some(matches) : ids.every(matches);
    };
  }
  const normalized = field === "wacchoi" ? terms.map(normalizeWacchoiQuery).filter(Boolean) : terms;
  if (normalized.length === 0) return () => false;
  const matches = createSearchTermsMatcher(normalized, orMode);
  return field === "name"
    ? (response) => matches(response.name.toLowerCase())
    : (response) => matches(response.wacchoi.toLowerCase());
}

/**
 * 板内検索の条件を一度だけ正規化し、全レスへ再利用する判定関数を作る。
 * @param query 利用者が入力した検索語。
 * @param field 検索対象の欄。
 * @param orMode trueならOR、falseならAND条件として扱う。
 * @param regexMode trueなら入力全体を正規表現として扱う。
 * @returns 解析済みレスを受け取る判定関数。
 */
export function createBoardResponseMatcher(
  query: string,
  field: BoardResponseSearchField,
  orMode: boolean,
  regexMode = false,
) {
  if (field === "body") {
    const matchesBody = createBoardBodyMatcher(query, orMode, regexMode);
    return (response: DatResponseSearchFields) => matchesBody(response.body);
  }
  if (field !== "all") return createBoardIdentityMatcher(query, field, orMode, regexMode);
  if (regexMode) {
    const matches = createSearchQueryMatcher(query, false, true);
    return (response: DatResponseSearchFields) =>
      matches(response.body) ||
      matches(response.name) ||
      matches(response.donguri) ||
      matches(response.id ? `ID:${response.id}` : "") ||
      matches(response.secondaryId ? `ID:${response.secondaryId}` : "") ||
      matches(response.wacchoi);
  }
  const terms = getSearchQueryTerms(query);
  if (terms.length === 0) return () => false;
  const uncased = terms.every((term) => UNCASED_SEARCH_TERM.test(term));
  // IDやURLの検索では、全語に必須の「:」がない長文を小文字化せずに除外できる。
  const requiresColon = terms.every((term) => term.includes(":"));
  return (response: DatResponseSearchFields) => {
    const body = uncased
      ? response.body
      : requiresColon && !response.body.includes(":")
        ? ""
        : response.body.toLowerCase();
    const name = uncased ? response.name : response.name.toLowerCase();
    const donguri = uncased ? response.donguri : response.donguri.toLowerCase();
    const wacchoi = uncased ? response.wacchoi : response.wacchoi.toLowerCase();
    // 大小文字を持たない検索語は「ID:」の文字を含まないため、ID本体だけで照合できる。
    const id = uncased || !response.id ? response.id : `ID:${response.id}`.toLowerCase();
    const secondaryId =
      uncased || !response.secondaryId ? response.secondaryId : `ID:${response.secondaryId}`.toLowerCase();
    for (const term of terms) {
      const matched =
        body.includes(term) ||
        name.includes(term) ||
        donguri.includes(term) ||
        id.includes(term) ||
        secondaryId.includes(term) ||
        wacchoi.includes(term);
      if (matched === orMode) return orMode;
    }
    return !orMode;
  };
}

/** キャッシュを優先し、未保存の場合だけスレッドのDAT全文を取得する。 */
async function loadSearchDat(threadUrl: string, signal?: AbortSignal) {
  if (signal?.aborted) throw signal.reason ?? new Error("検索を中断しました");
  const cache = await loadThreadCache(threadUrl).catch(() => null);
  if (signal?.aborted) throw signal.reason ?? new Error("検索を中断しました");
  return cache?.datText ?? fetchDat(threadUrl, signal);
}

/**
 * 板のスレッドを少数並行で走査し、一致レスだけを上限付きで返す。
 * @param options スレッド一覧、検索条件、キャンセル・進捗通知。
 * @returns 一致レスと失敗・打ち切り状態。
 */
export async function searchBoardResponses({
  threads,
  query,
  field,
  orMode,
  regexMode,
  signal,
  isCancelled = () => false,
  onMatches,
  onProgress,
}: SearchOptions) {
  const results: BoardResponseSearchResult[] = [];
  const threadOrder = new Map(threads.map((thread, index) => [thread.url, index]));
  let nextThreadIndex = 0;
  let completedThreadCount = 0;
  let failedThreadCount = 0;
  let truncated = false;
  const selection =
    field === "body"
      ? { selectBody: createBoardBodyMatcher(query, orMode, regexMode) }
      : field === "all"
        ? { selectResponse: createBoardResponseMatcher(query, field, orMode, regexMode) }
        : { selectIdentity: createBoardIdentityMatcher(query, field, orMode, regexMode) };
  const workerController = new AbortController();
  const abortWorkers = () => workerController.abort(signal?.reason);
  if (signal?.aborted) abortWorkers();
  else signal?.addEventListener("abort", abortWorkers, { once: true });
  const externallyCancelled = () => signal?.aborted === true || isCancelled();

  const searchNext = async () => {
    while (!workerController.signal.aborted && !externallyCancelled() && !truncated) {
      const index = nextThreadIndex;
      nextThreadIndex += 1;
      const thread = threads[index];
      if (!thread) return;
      let completed = false;
      try {
        const datText = await loadSearchDat(thread.url, workerController.signal);
        if (externallyCancelled() || truncated) return;
        const responses = await runDatParseScheduled("background", workerController.signal, (parseSignal) =>
          searchDatResponses(datText, 0, {
            signal: parseSignal,
            maxResults: MAX_BOARD_RESPONSE_SEARCH_RESULTS - results.length,
            ...selection,
          }),
        );
        if (externallyCancelled() || truncated) return;
        const threadMatches = responses
          .slice(0, MAX_BOARD_RESPONSE_SEARCH_RESULTS - results.length)
          .map((response) => ({ thread, response }));
        results.push(...threadMatches);
        if (results.length >= MAX_BOARD_RESPONSE_SEARCH_RESULTS) {
          truncated = true;
          workerController.abort(new Error("検索結果が上限に達しました"));
        }
        completed = true;
        if (!externallyCancelled() && threadMatches.length > 0) onMatches?.(threadMatches);
      } catch {
        if (!externallyCancelled() && !truncated) {
          failedThreadCount += 1;
          completed = true;
        }
      } finally {
        if (completed && !externallyCancelled()) {
          completedThreadCount += 1;
          onProgress?.({ completedThreadCount, failedThreadCount, totalThreadCount: threads.length });
        }
      }
    }
  };

  try {
    await Promise.all(Array.from({ length: Math.min(SEARCH_CONCURRENCY, threads.length) }, () => searchNext()));
  } finally {
    signal?.removeEventListener("abort", abortWorkers);
  }
  results.sort((left, right) => {
    const threadDifference = (threadOrder.get(left.thread.url) ?? 0) - (threadOrder.get(right.thread.url) ?? 0);
    return threadDifference || left.response.index - right.response.index;
  });
  return {
    results,
    completedThreadCount,
    failedThreadCount,
    truncated,
    cancelled: signal?.aborted === true || isCancelled(),
  };
}
