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

function createCacheKey(kind: CacheKind, url: string) {
  return `${CACHE_KEY_PREFIX}${kind}:${hashUrl(url)}`;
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

async function loadIndex() {
  const value = await AsyncStorage.getItem(CACHE_INDEX_KEY);
  if (!value) return [];
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (entry): entry is CacheIndexEntry =>
        entry &&
        typeof entry === "object" &&
        typeof entry.key === "string" &&
        (entry.kind === "boards" || entry.kind === "threads") &&
        typeof entry.updatedAt === "number",
    );
  } catch {
    return [];
  }
}

/** 保存件数を種類別に制限し、長期間の利用でもナビゲーションキャッシュを増やし続けない。 */
async function saveCache<T>(kind: CacheKind, url: string, data: T) {
  return enqueueSave(async () => {
    const updatedAt = Date.now();
    const key = createCacheKey(kind, url);
    await AsyncStorage.setItem(key, JSON.stringify({ url, updatedAt, data } satisfies NavigationCache<T>));

    const current = (await loadIndex()).filter((entry) => entry.key !== key);
    const next = [{ key, kind, updatedAt }, ...current];
    const kept: CacheIndexEntry[] = [];
    const removed: CacheIndexEntry[] = [];
    const counts: Record<CacheKind, number> = { boards: 0, threads: 0 };
    for (const entry of next) {
      const limit = entry.kind === "boards" ? MAX_BOARD_MENU_CACHES : MAX_THREAD_LIST_CACHES;
      if (counts[entry.kind] < limit) {
        counts[entry.kind] += 1;
        kept.push(entry);
      } else {
        removed.push(entry);
      }
    }
    if (removed.length > 0) await AsyncStorage.multiRemove(removed.map((entry) => entry.key));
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
