/** 板メニューとスレッド一覧のオフラインキャッシュを管理する。 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { BoardCategory } from "@/functions/board/fetchBoards";
import type { Thread } from "@/functions/thread/fetchThreads";

import { createSerialTaskQueue } from "./serialTaskQueue.ts";

const CACHE_INDEX_KEY = "navigation-cache-index-v1";
const CACHE_KEY_PREFIX = "navigation-cache-v1:";
const MAX_BOARD_MENU_CACHES = 12;
const MAX_THREAD_LIST_CACHES = 30;

type CacheKind = "boards" | "threads";
type CacheIndexEntry = { key: string; kind: CacheKind; updatedAt: number };
type NavigationCache<T> = { url: string; updatedAt: number; data: T };

const enqueueSave = createSerialTaskQueue();

function hashUrl(url: string) {
  let hash = 0x811c9dc5;
  for (let index = 0; index < url.length; index += 1) {
    hash = Math.imul(hash ^ url.charCodeAt(index), 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/** 索引検証と保存時に同じ種類別の接頭辞を使う。 */
function cacheKeyPrefix(kind: CacheKind) {
  return `${CACHE_KEY_PREFIX}${kind}:`;
}

function createCacheKey(kind: CacheKind, url: string) {
  return cacheKeyPrefix(kind) + hashUrl(url);
}

function isBoardCategories(value: unknown): value is BoardCategory[] {
  return (
    Array.isArray(value) &&
    value.every(
      (category) =>
        category &&
        typeof category === "object" &&
        typeof category.name === "string" &&
        Array.isArray(category.boards) &&
        category.boards.every(
          (board: unknown) =>
            board &&
            typeof board === "object" &&
            typeof (board as { name?: unknown }).name === "string" &&
            typeof (board as { url?: unknown }).url === "string",
        ),
    )
  );
}

function isThreads(value: unknown): value is Thread[] {
  return (
    Array.isArray(value) &&
    value.every(
      (thread) =>
        thread &&
        typeof thread === "object" &&
        typeof thread.key === "string" &&
        typeof thread.title === "string" &&
        typeof thread.responseCount === "number" &&
        Number.isFinite(thread.responseCount) &&
        typeof thread.url === "string",
    )
  );
}

async function loadCache<T>(kind: CacheKind, url: string, validate: (value: unknown) => value is T) {
  const value = await AsyncStorage.getItem(createCacheKey(kind, url));
  if (!value) return null;
  try {
    const cache = JSON.parse(value) as Partial<NavigationCache<unknown>>;
    return cache.url === url && typeof cache.updatedAt === "number" && validate(cache.data)
      ? ({ url, updatedAt: cache.updatedAt, data: cache.data } as NavigationCache<T>)
      : null;
  } catch {
    return null;
  }
}

/** 破損した索引から別の保存領域を削除しないよう、生成可能なキーだけを認める。 */
function isCacheIndexEntry(entry: unknown): entry is CacheIndexEntry {
  if (!entry || typeof entry !== "object") return false;
  const { key, kind, updatedAt } = entry as Partial<CacheIndexEntry>;
  if (typeof key !== "string" || (kind !== "boards" && kind !== "threads") || !Number.isFinite(updatedAt)) return false;
  const prefix = cacheKeyPrefix(kind);
  return key.startsWith(prefix) && /^[0-9a-f]{8}$/.test(key.slice(prefix.length));
}

/** 新しい順の索引を読み込み、同じキーが保持と削除の両方に入るのを防ぐ。 */
async function loadIndex() {
  const value = await AsyncStorage.getItem(CACHE_INDEX_KEY);
  if (!value) return [];
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    return parsed.filter((entry): entry is CacheIndexEntry => {
      if (!isCacheIndexEntry(entry) || seen.has(entry.key)) return false;
      seen.add(entry.key);
      return true;
    });
  } catch {
    return [];
  }
}

/** 新しい順に並んだ索引を、種類別の保持対象と削除対象に分ける。 */
function partitionIndex(entries: CacheIndexEntry[]) {
  const kept: CacheIndexEntry[] = [];
  const removed: string[] = [];
  const remaining: Record<CacheKind, number> = { boards: MAX_BOARD_MENU_CACHES, threads: MAX_THREAD_LIST_CACHES };
  for (const entry of entries) {
    if (remaining[entry.kind] > 0) {
      remaining[entry.kind]--;
      kept.push(entry);
    } else {
      removed.push(entry.key);
    }
  }
  return { kept, removed };
}

/** 保存件数を種類別に制限し、長期間の利用でもナビゲーションキャッシュを増やし続けない。 */
async function saveCache<T>(kind: CacheKind, url: string, data: T) {
  return enqueueSave(async () => {
    const updatedAt = Date.now();
    const key = createCacheKey(kind, url);
    const current = partitionIndex((await loadIndex()).filter((entry) => entry.key !== key));
    // 前回の削除が失敗し続ける間は、新しい項目を積み増さない。
    if (current.removed.length) await AsyncStorage.multiRemove(current.removed);
    const next = [{ key, kind, updatedAt }, ...current.kept];
    const { kept, removed } = partitionIndex(next);
    // 削除に失敗しても、次回の保存で再び整理できるよう削除対象を索引に残しておく。
    // 画面反映と同じタイミングで全件を直列化せず、索引の読込と古い項目の整理を先に済ませる。
    const value = JSON.stringify({ url, updatedAt, data } satisfies NavigationCache<T>);
    await AsyncStorage.multiSet([
      [key, value],
      [CACHE_INDEX_KEY, JSON.stringify(next)],
    ]);
    if (!removed.length) return;
    await AsyncStorage.multiRemove(removed);
    await AsyncStorage.setItem(CACHE_INDEX_KEY, JSON.stringify(kept));
  });
}

/**
 * 前回取得した板メニューを読み込む。
 * @param url 掲示板設定のURL。
 * @returns 保存日時と板カテゴリ。未保存または破損時はnull。
 */
export function loadBoardMenuCache(url: string) {
  return loadCache("boards", url, isBoardCategories);
}

/**
 * 取得に成功した板メニューをオフライン閲覧用に保存する。
 * @param url 掲示板設定のURL。
 * @param categories 保存する板カテゴリ。
 */
export function saveBoardMenuCache(url: string, categories: BoardCategory[]) {
  return saveCache("boards", url, categories);
}

/**
 * 前回取得したスレッド一覧を読み込む。
 * @param url 板URL。
 * @returns 保存日時とスレッド一覧。未保存または破損時はnull。
 */
export function loadThreadListCache(url: string) {
  return loadCache("threads", url, isThreads);
}

/**
 * 取得に成功したスレッド一覧をオフライン閲覧用に保存する。
 * @param url 板URL。
 * @param threads 保存するスレッド一覧。
 */
export function saveThreadListCache(url: string, threads: Thread[]) {
  return saveCache("threads", url, threads);
}
