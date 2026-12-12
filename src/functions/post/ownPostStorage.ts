/** 自分レスの確定ハッシュと投稿候補を保存し、同一スレッドの更新を順序付ける。 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { typeParseDat } from "@/functions/dat/parseDat";
import { createSerialTaskQueue } from "../common/serialTaskQueue.ts";
import { matchOwnPostCandidates, normalizeOwnPostCandidate, type OwnPostCandidate } from "./ownPostMatcher";

import {
  deletePrivatePostValue,
  loadPrivatePostValue,
  OWN_POST_CANDIDATES_PREFIX,
  savePrivatePostValue,
} from "./privatePostStorage";

const HASH_STORAGE_PREFIX = "own-post-hashes-v2:";
const CANDIDATE_LIFETIME = 24 * 60 * 60 * 1_000;
const MAX_HASHES_PER_THREAD = 500;
const MAX_CANDIDATES_PER_THREAD = 20;
const operationQueues = new Map<string, ReturnType<typeof createSerialTaskQueue>>();

/** 保存と操作キューで同じURL表記を使えるよう、前後の空白を除いてキーを作る。 */
function getStorageKey(prefix: string, threadUrl: string) {
  return `${prefix}${encodeURIComponent(threadUrl.trim())}`;
}

/** 同じスレッドの候補解決と手動変更を直列化し、後発の変更が古い保存に上書きされるのを防ぐ。 */
function enqueueOwnPostOperation<T>(threadUrl: string, operation: () => Promise<T>) {
  const queueKey = threadUrl.trim();
  const queue = operationQueues.get(queueKey) ?? createSerialTaskQueue();
  operationQueues.set(queueKey, queue);
  const result = queue(operation);
  const completion = queue.waitForPending();
  void completion.then(() => {
    if (queue.waitForPending() === completion) operationQueues.delete(queueKey);
  });
  return result;
}

/** 保留中の投稿を復号し、正規化できた候補だけを返す。 */
async function loadCandidates(threadUrl: string) {
  const value = await loadPrivatePostValue(getStorageKey(OWN_POST_CANDIDATES_PREFIX, threadUrl));
  if (!value) return [];

  try {
    const parsed = JSON.parse(value) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(normalizeOwnPostCandidate)
      .filter((candidate): candidate is OwnPostCandidate => candidate !== null);
  } catch {
    return [];
  }
}

/** 照合待ちの候補を暗号化して保存し、空なら保存キーを削除する。 */
async function saveCandidates(threadUrl: string, candidates: OwnPostCandidate[]) {
  const key = getStorageKey(OWN_POST_CANDIDATES_PREFIX, threadUrl);
  if (candidates.length === 0) {
    await deletePrivatePostValue(key);
    return;
  }
  await savePrivatePostValue(key, JSON.stringify(candidates.slice(-MAX_CANDIDATES_PER_THREAD)));
}

/** 自分レスの完全ハッシュを上限内へ収めて保存し、実際に保存した集合を返す。 */
async function saveOwnPostHashes(threadUrl: string, hashes: ReadonlySet<string>) {
  const savedHashes = new Set([...hashes].slice(-MAX_HASHES_PER_THREAD));
  const key = getStorageKey(HASH_STORAGE_PREFIX, threadUrl);
  if (savedHashes.size === 0) await AsyncStorage.removeItem(key);
  else await AsyncStorage.setItem(key, JSON.stringify([...savedHashes]));
  return savedHashes;
}

/**
 * 投稿成功時の入力値と時刻範囲を、次回dat取得時の照合候補として保存する。
 * @param threadUrl 投稿したスレッドURL。
 * @param candidate 投稿前後の入力値、レス数、端末時刻。
 */
export async function recordOwnPostCandidate(threadUrl: string, candidate: OwnPostCandidate) {
  const normalized = normalizeOwnPostCandidate(candidate);
  if (!normalized?.body) return;
  await enqueueOwnPostOperation(threadUrl, async () => {
    const candidates = await loadCandidates(threadUrl);
    await saveCandidates(threadUrl, [...candidates, normalized]);
  });
}

/**
 * スレッドで確定済みの自分レス完全ハッシュを読み込む。
 * @param threadUrl 対象スレッドURL。
 * @returns 指定された6要素由来の完全ハッシュ集合。
 */
export async function loadOwnPostHashes(threadUrl: string) {
  const value = await AsyncStorage.getItem(getStorageKey(HASH_STORAGE_PREFIX, threadUrl));
  if (!value) return new Set<string>();

  try {
    const parsed = JSON.parse(value) as unknown;
    if (!Array.isArray(parsed)) return new Set<string>();
    return new Set(parsed.filter((hash): hash is string => typeof hash === "string" && hash.length > 0));
  } catch {
    return new Set<string>();
  }
}

/**
 * 指定レスを自分のレスとして手動設定または解除する。
 * @param threadUrl 対象スレッドURL。
 * @param responseHash 対象レスの完全ハッシュ。
 * @param marked 自分のレスとして扱う場合はtrue、解除する場合はfalse。
 * @returns 変更後に保存された自分レス完全ハッシュ集合。
 */
export async function setOwnPostMarked(threadUrl: string, responseHash: string, marked: boolean) {
  return enqueueOwnPostOperation(threadUrl, async () => {
    const hashes = await loadOwnPostHashes(threadUrl);
    if (marked) hashes.add(responseHash);
    else hashes.delete(responseHash);
    return saveOwnPostHashes(threadUrl, hashes);
  });
}

/**
 * 未確定の投稿候補を取得済みレスと照合し、一意に特定できた完全ハッシュだけを保存する。
 * 本文・名前による候補が0件の場合は、レス番号・時刻範囲内のIDまたはワッチョイ一致を利用する。
 * 同じ入力・時刻範囲のレスが複数ある場合は誤検知を避け、候補を未確定のまま残す。
 * @param threadUrl 対象スレッドURL。
 * @param posts 解析済みの全レス。
 * @returns 確定済みの自分レス完全ハッシュ集合。
 */
export async function resolveOwnPostHashes(threadUrl: string, posts: typeParseDat[]) {
  return enqueueOwnPostOperation(threadUrl, async () => {
    const [hashes, candidates] = await Promise.all([loadOwnPostHashes(threadUrl), loadCandidates(threadUrl)]);
    const now = Date.now();
    const activeCandidates = candidates.filter((candidate) => now - candidate.completedAt <= CANDIDATE_LIFETIME);
    const matched = matchOwnPostCandidates(posts, hashes, activeCandidates);
    const savedHashes =
      matched.hashes.size === hashes.size && hashes.size <= MAX_HASHES_PER_THREAD
        ? hashes
        : await saveOwnPostHashes(threadUrl, matched.hashes);
    if (
      matched.remaining.length !== candidates.length ||
      matched.remaining.some((candidate, index) => candidate !== candidates[index])
    ) {
      await saveCandidates(threadUrl, matched.remaining);
    }
    return savedHashes;
  });
}
