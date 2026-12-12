/** 本文のURLとタイトルの類似度から、次スレ候補を同じ板に絞って抽出する。 */
import { matchHttpUrls } from "../url/httpUrl.ts";

export type NextThreadSearchThread = {
  key: string;
  title: string;
  responseCount: number;
  url: string;
};

export type NextThreadSearchResponse = {
  index: number;
  body: string;
};

export type ResolvedNextThreadUrl = {
  boardUrl: string;
  threadKey: string;
  threadUrl: string;
};

export type NextThreadCandidate = {
  key: string;
  title: string;
  responseCount: number | null;
  url: string;
  boardUrl: string;
  source: "response" | "title";
  sourceResponseNumber: number | null;
};

type FindNextThreadCandidatesParams = {
  currentTitle: string;
  currentThreadUrl: string;
  boardUrl: string;
  responses: readonly NextThreadSearchResponse[];
  threads: readonly NextThreadSearchThread[];
  resolveThreadUrl: (rawUrl: string) => ResolvedNextThreadUrl | null;
};

const NEXT_THREAD_LABEL_PATTERN = /次\s*スレ/u;
const MAX_RESPONSE_SCAN_COUNT = 100;
const MAX_CANDIDATE_COUNT = 10;
const TITLE_SIMILARITY_THRESHOLD = 0.55;

/** 比較用にURLの末尾スラッシュとHTTP表記差を揃える。 */
function normalizeUrl(rawUrl: string) {
  try {
    const url = new URL(rawUrl);
    if (url.protocol === "http:") url.protocol = "https:";
    url.hash = "";
    url.search = "";
    url.pathname = url.pathname.replace(/\/+$/u, "");
    return url.toString();
  } catch {
    return rawUrl.replace(/\/+$/u, "");
  }
}

/** 連番と末尾の括弧書きを除き、シリーズ名として比較できる文字列へ揃える。 */
export function normalizeNextThreadSeriesTitle(title: string) {
  return title
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[【[（(][^】\]）)]*[】\]）)]\s*$/gu, "")
    .replace(/[0-9]+/gu, "")
    .replace(/[\s\p{P}\p{S}]+/gu, "");
}

/** 比較元の正規化と二文字単位の集計を、候補一覧で共有する。 */
function createNextThreadTitleScorer(currentTitle: string) {
  const current = normalizeNextThreadSeriesTitle(currentTitle);
  if (!current) return () => 0;
  const currentLength = Math.max(1, current.length - 1);
  const counts = new Map<string, number>();
  for (let index = 0; index < currentLength; index += 1) {
    const bigram = current.slice(index, index + 2);
    counts.set(bigram, (counts.get(bigram) ?? 0) + 1);
  }

  return (candidateTitle: string) => {
    const candidate = normalizeNextThreadSeriesTitle(candidateTitle);
    if (!candidate) return 0;
    if (candidate === current) return 1;

    const candidateLength = Math.max(1, candidate.length - 1);
    let matched: Map<string, number> | undefined;
    let overlap = 0;
    for (let index = 0; index < candidateLength; index += 1) {
      const bigram = candidate.slice(index, index + 2);
      const limit = counts.get(bigram);
      if (limit === undefined) continue;
      const used = matched?.get(bigram) ?? 0;
      if (used === limit) continue;
      matched ??= new Map();
      matched.set(bigram, used + 1);
      overlap += 1;
    }
    return (2 * overlap) / (currentLength + candidateLength);
  };
}

/** タイトルを正規化し、Dice係数を0から1で返す。 */
export function getNextThreadTitleSimilarity(currentTitle: string, candidateTitle: string) {
  return createNextThreadTitleScorer(currentTitle)(candidateTitle);
}

/** 一般的な掲示板URLの末尾からスレッドキーを取得する。 */
function getNumericThreadKey(threadUrl: string) {
  try {
    const segments = new URL(threadUrl).pathname.split("/").filter(Boolean);
    for (let index = segments.length - 1; index >= 0; index -= 1) {
      if (/^\d{9,}$/u.test(segments[index])) return Number(segments[index]);
    }
  } catch {
    // URLとして解釈できない場合は、新旧判定を行わず候補を残す。
  }
  return null;
}

/**
 * レス内の明示URLと同じ板の現行タイトルから、利用者が選べる次スレ候補を作る。
 * @param params 現在スレッド、解析済みレス、板の現行一覧、URL解決処理。
 * @returns 明示URLを優先し、重複を除いた最大10件の候補。
 */
export function findNextThreadCandidates(params: FindNextThreadCandidatesParams): NextThreadCandidate[] {
  const currentUrl = normalizeUrl(params.currentThreadUrl);
  const currentBoardUrl = normalizeUrl(params.boardUrl);
  let threadByKey: Map<string, NextThreadSearchThread> | undefined;
  const candidates: NextThreadCandidate[] = [];
  const seenUrls = new Set<string>([currentUrl]);

  const recentResponses = params.responses.slice(-MAX_RESPONSE_SCAN_COUNT).reverse();
  for (const response of recentResponses) {
    if (!NEXT_THREAD_LABEL_PATTERN.test(response.body)) continue;
    for (const match of matchHttpUrls(response.body)) {
      const destination = params.resolveThreadUrl(match[0]);
      if (!destination || normalizeUrl(destination.boardUrl) !== currentBoardUrl) continue;
      const normalizedThreadUrl = normalizeUrl(destination.threadUrl);
      if (seenUrls.has(normalizedThreadUrl)) continue;
      seenUrls.add(normalizedThreadUrl);
      threadByKey ??= new Map(params.threads.map((thread) => [thread.key, thread]));
      const thread = threadByKey.get(destination.threadKey);
      candidates.push({
        key: destination.threadKey,
        title: thread?.title ?? destination.threadUrl,
        responseCount: thread?.responseCount ?? null,
        url: destination.threadUrl,
        boardUrl: destination.boardUrl,
        source: "response",
        sourceResponseNumber: response.index,
      });
      if (candidates.length === MAX_CANDIDATE_COUNT) return candidates;
    }
  }

  const currentThreadKey = getNumericThreadKey(params.currentThreadUrl);
  const scoreTitle = createNextThreadTitleScorer(params.currentTitle);
  const titleCandidates: { thread: NextThreadSearchThread; similarity: number }[] = [];
  for (const thread of params.threads) {
    const threadKey = Number(thread.key);
    if (currentThreadKey !== null && Number.isSafeInteger(threadKey) && threadKey <= currentThreadKey) continue;
    const similarity = scoreTitle(thread.title);
    if (similarity < TITLE_SIMILARITY_THRESHOLD || seenUrls.has(normalizeUrl(thread.url))) continue;
    titleCandidates.push({ thread, similarity });
  }
  titleCandidates.sort(
    (left, right) => right.similarity - left.similarity || Number(right.thread.key) - Number(left.thread.key),
  );

  for (const { thread } of titleCandidates) {
    if (candidates.length >= MAX_CANDIDATE_COUNT) break;
    candidates.push({
      key: thread.key,
      title: thread.title,
      responseCount: thread.responseCount,
      url: thread.url,
      boardUrl: params.boardUrl,
      source: "title",
      sourceResponseNumber: null,
    });
  }
  return candidates;
}
