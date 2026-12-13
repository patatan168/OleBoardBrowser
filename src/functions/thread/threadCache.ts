/** DAT本文と解析結果、閲覧履歴の永続保存を管理する。 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { isPuniBoardUrl } from "@/functions/board/puniThreadDefaultName";
import { parseStoredSettingsJson } from "@/functions/common/parseStoredSettingsJson";
import { INITIAL_LAYOUT_HINT_SCHEMA_VERSION } from "@/functions/common/responseTextMetrics";
import { createSerialTaskQueue } from "@/functions/common/serialTaskQueue";
import type { typeParseDat } from "@/functions/dat/parseDat";
import { clearResponseLayoutCacheKeys } from "@/functions/thread/responseLayoutCacheKey";
import { createThreadCacheReadTracker } from "@/functions/thread/threadCacheReadTracker";
import {
  normalizeHistory,
  type ThreadHistoryEntry,
  type ThreadHistoryInput,
  updateThreadHistoryIndex,
} from "@/functions/thread/threadHistoryIndex";
import { BOARD_ENCODINGS, type EncodingHint } from "../common/boardEncoding.ts";

export type { ThreadHistoryEntry, ThreadHistoryInput } from "@/functions/thread/threadHistoryIndex";

import {
  clearThreadDatMemory,
  forgetThreadDatMemory,
  getThreadDatMemoryValue,
  rememberThreadDatMemoryValue,
} from "@/functions/thread/threadDatMemoryCache";
import {
  clearThreadFileCache,
  readThreadFileCacheText,
  removeThreadFileCache,
  THREAD_FILE_CACHE_SUPPORTED,
  writeThreadFileCache,
} from "@/functions/thread/threadFileCache";
import { shouldUseThreadFileCache } from "@/functions/thread/threadFileCachePolicy";
import { clearThreadLayoutEstimateSnapshots } from "@/functions/thread/threadLayoutEstimateSnapshot";
import {
  createThreadLayoutEstimateStorageKey,
  enqueueThreadLayoutEstimateRemoval,
  restoreThreadLayoutEstimateSnapshot,
  THREAD_LAYOUT_ESTIMATE_STORAGE_KEY_PREFIX,
} from "@/functions/thread/threadLayoutEstimateStorage";
import { getConfiguredThreadMemoryCacheLimit } from "@/functions/thread/threadMemoryCacheBudget";
import {
  appendEncodedStoredPostRows,
  encodeStoredPostRows,
  normalizeStoredPostRows,
  normalizeStoredPosts,
  type StoredThreadPostRow,
} from "@/functions/thread/threadParsedCache";
import { clearThreadPresentationContentModels } from "@/functions/thread/threadPresentationContentModels";
import { clearThreadReadPositions, deleteThreadReadPositions } from "@/functions/thread/threadReadPosition";

const HISTORY_STORAGE_KEY = "thread-history-v1";
const CACHE_STORAGE_KEY_PREFIX = "thread-dat-cache-v1:";
const PARSED_CACHE_STORAGE_KEY_PREFIX = "thread-parsed-cache-v1:";
const CACHE_FORMAT_VERSION = 3;
const LEGACY_PARSED_CACHE_FORMAT_VERSION = 3;
const PARSED_CACHE_FORMAT_VERSION = 4;
const PARSED_BODY_SCHEMA_BEFORE_PUNI_NAMES = 5;
const PARSED_BODY_SCHEMA_VERSION = 6;
const enqueueHistoryOperation = createSerialTaskQueue();
const datReads = createThreadCacheReadTracker<ThreadDatCache>();
const parsedReads = createThreadCacheReadTracker<typeParseDat[]>();

type SerializedParsedCacheEntry = Readonly<{
  posts: typeParseDat[];
  value: string;
}>;

const serializedParsedCacheByUrl = new Map<string, SerializedParsedCacheEntry>();

/** 追加保存用の直列化済み解析キャッシュを直近2スレッドだけ保持する。 */
function rememberSerializedParsedCache(threadUrl: string, entry: SerializedParsedCacheEntry) {
  serializedParsedCacheByUrl.delete(threadUrl);
  serializedParsedCacheByUrl.set(threadUrl, entry);
  while (serializedParsedCacheByUrl.size > Math.min(2, getConfiguredThreadMemoryCacheLimit())) {
    const oldestUrl = serializedParsedCacheByUrl.keys().next().value;
    if (oldestUrl === undefined) break;
    serializedParsedCacheByUrl.delete(oldestUrl);
  }
}

/** 保存済みレス列が現在の先頭と同じオブジェクト列なら、追加直列化へ再利用する。 */
function hasSameStoredPostPrefix(stored: readonly typeParseDat[], current: readonly typeParseDat[]) {
  if (stored.length >= current.length) return false;
  for (let index = 0; index < stored.length; index += 1) {
    if (stored[index] !== current[index]) return false;
  }
  return true;
}

export type ThreadDatCache = {
  datText: string;
  /** 上流DATの取得済みバイト数。HTMLから復元したDATは0で全文再取得する。 */
  byteLength: number;
  encoding?: EncodingHint;
  updatedAt: number;
  /** 次回起動時に全文DAT解析を省くための解析済みレス。 */
  posts?: typeParseDat[];
  /** 旧形式の取得位置を信用せず、表示後に一度だけ全文取得する。 */
  requiresFullRefresh?: boolean;
  /** 大容量の旧DB保存を、表示後に永続ファイルへ移行する。 */
  requiresStorageMigration?: boolean;
};

type StoredThreadDatCache = Omit<ThreadDatCache, "posts" | "requiresFullRefresh" | "requiresStorageMigration"> & {
  formatVersion: number;
};

type StoredThreadDatFileCache = Omit<StoredThreadDatCache, "datText"> & {
  storage: "file";
  fileName: string;
  datTextLength: number;
};

type StoredThreadParsedCache = {
  formatVersion: number;
  bodySchemaVersion: number;
  initialLayoutHintSchemaVersion: number;
  rows: StoredThreadPostRow[];
};

type StoredThreadParsedFileCache = {
  formatVersion: number;
  storage: "file";
  fileName: string;
  textLength: number;
};

/** スレッドURLに対応するDATキャッシュの保存キーを作成する。 */
function createCacheKey(threadUrl: string) {
  return `${CACHE_STORAGE_KEY_PREFIX}${encodeURIComponent(threadUrl)}`;
}

/** スレッドURLに対応する解析済みレスキャッシュの保存キーを作成する。 */
function createParsedCacheKey(threadUrl: string) {
  return `${PARSED_CACHE_STORAGE_KEY_PREFIX}${encodeURIComponent(threadUrl)}`;
}

/** 指定スレッドのDATと解析済みレスに対応する全保存キーを返す。 */
function createThreadCacheKeys(threadUrl: string) {
  return [createCacheKey(threadUrl), createParsedCacheKey(threadUrl), createThreadLayoutEstimateStorageKey(threadUrl)];
}

/** 保存キュー内で履歴を読み、不正な索引があれば変更前にエラーを返す。 */
async function loadThreadHistoryRaw(): Promise<ThreadHistoryEntry[]> {
  const value = await AsyncStorage.getItem(HISTORY_STORAGE_KEY);
  if (value === null) return [];
  const stored = parseStoredSettingsJson(value, "array", "閲覧履歴") as unknown[];
  return normalizeHistory(stored).sort((a, b) => b.lastOpenedAt - a.lastOpenedAt);
}

/**
 * 保存された閲覧履歴を新しい順に読み込む。進行中の履歴更新があれば完了を待つ。
 * @returns 最大100件のスレッド履歴。
 * @throws 索引の形式が不正か、保存領域から読み込めない場合。
 */
export function loadThreadHistory(): Promise<ThreadHistoryEntry[]> {
  return enqueueHistoryOperation(loadThreadHistoryRaw);
}

/**
 * 閲覧順を変えずに複数スレッドの終了状態を更新する。
 * 履歴に存在しないURLは追加しない。
 * @param states 更新するスレッドURLと終了状態。
 */
export function setThreadHistoryEndStates(states: readonly { url: string; ended: boolean }[]): Promise<void> {
  if (states.length === 0) return Promise.resolve();
  return enqueueHistoryOperation(async () => {
    const current = await loadThreadHistoryRaw();
    const stateByUrl = new Map(states.map((state) => [state.url, state.ended]));
    let changed = false;
    const entries = current.map((entry) => {
      const ended = stateByUrl.get(entry.url);
      if (ended === undefined || ended === entry.ended) return entry;
      changed = true;
      return { ...entry, ended };
    });
    if (changed) await AsyncStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(entries));
  });
}

/**
 * スレッドのDATキャッシュを読み込む。
 * @param threadUrl 読み込むスレッドURL。
 * @returns 有効なキャッシュ。未保存・破損時はnull。
 */
export async function loadThreadCache(threadUrl: string): Promise<ThreadDatCache | null> {
  const memoryCache = getThreadDatMemoryValue(threadUrl);
  if (memoryCache) return memoryCache;
  await enqueueHistoryOperation.waitForPending();
  return (
    getThreadDatMemoryValue(threadUrl) ??
    datReads.read(threadUrl, (canRemember) => loadThreadCacheFromStorage(threadUrl, canRemember))
  );
}

/** 保存形式を判別し、読込中に更新やメモリ解放が発生した場合は再保持を抑止する。 */
async function loadThreadCacheFromStorage(threadUrl: string, canRemember: () => boolean) {
  const value = await AsyncStorage.getItem(createCacheKey(threadUrl));
  if (!value) return null;
  try {
    const cache = JSON.parse(value) as Partial<StoredThreadDatCache & StoredThreadDatFileCache> & { posts?: unknown };
    const encoding =
      cache.encoding === "auto" || BOARD_ENCODINGS.some((e) => e === cache.encoding) ? cache.encoding : undefined;
    if (cache.storage === "file") {
      if (
        cache.formatVersion !== CACHE_FORMAT_VERSION ||
        typeof cache.fileName !== "string" ||
        !Number.isSafeInteger(cache.datTextLength) ||
        (cache.datTextLength ?? -1) < 0 ||
        !Number.isSafeInteger(cache.byteLength) ||
        (cache.byteLength ?? -1) < 0
      ) {
        return null;
      }
      const datText = await readThreadFileCacheText(cache.fileName, cache.datTextLength as number);
      if (datText === null) return null;
      const normalized = {
        datText,
        byteLength: cache.byteLength as number,
        ...(encoding ? { encoding } : { requiresFullRefresh: true }),
        updatedAt: cache.updatedAt ?? 0,
      };
      if (canRemember()) rememberThreadDatMemoryValue(threadUrl, normalized);
      return normalized;
    }
    // 旧デコーダー由来だけを破棄し、現行デコーダーでも復元不能な元DATの文字まで破損扱いしない。
    if (cache.formatVersion !== CACHE_FORMAT_VERSION && cache.datText?.includes("�")) return null;
    const normalized =
      typeof cache.datText === "string" && Number.isSafeInteger(cache.byteLength) && (cache.byteLength ?? -1) >= 0
        ? {
            datText: cache.datText,
            byteLength: cache.byteLength as number,
            ...(encoding ? { encoding } : {}),
            updatedAt: cache.updatedAt ?? 0,
            posts: normalizeStoredPosts(cache.posts),
            requiresFullRefresh: !encoding || cache.formatVersion !== CACHE_FORMAT_VERSION,
            requiresStorageMigration: shouldUseThreadFileCache(THREAD_FILE_CACHE_SUPPORTED),
          }
        : null;
    if (normalized && canRemember()) rememberThreadDatMemoryValue(threadUrl, normalized);
    return normalized;
  } catch {
    return null;
  }
}

/** 検証済みの対象URLの保持中レスを同期で返してLRUを更新し、未保持ならnullを返す。 */
export function getCachedThreadParsedDat(threadUrl: string): typeParseDat[] | null {
  const memoryCache = getThreadDatMemoryValue(threadUrl);
  if (memoryCache?.posts) return memoryCache.posts;
  // 検証・保存済みの配列を再利用し、開き直しでファイル読込と全件復元を繰り返さない。
  const serializedCache = serializedParsedCacheByUrl.get(threadUrl);
  if (serializedCache) {
    rememberSerializedParsedCache(threadUrl, serializedCache);
    return serializedCache.posts;
  }
  return null;
}

/**
 * 解析キャッシュを検証し、古い初期表示ヒントは本文の再利用から分離する。
 * @param threadUrl 読み込むスレッドURL。
 * @param immediate 初回表示用の同期ファイル読取を使うか。
 * @param canRemember 読込結果をメモリへ保持してよいか。
 * @returns 検証済みレス。未保存・破損時はnull。
 */
async function loadThreadParsedCacheFromStorage(
  threadUrl: string,
  immediate: boolean,
  canRemember: () => boolean,
): Promise<typeParseDat[] | null> {
  const entries = await AsyncStorage.multiGet([
    createParsedCacheKey(threadUrl),
    createThreadLayoutEstimateStorageKey(threadUrl),
  ]);
  const value = entries[0]?.[1];
  if (canRemember()) restoreThreadLayoutEstimateSnapshot(threadUrl, entries[1]?.[1]);
  if (!value) return null;
  try {
    type CacheBody = Partial<StoredThreadParsedCache> & { posts?: unknown };
    const cache = JSON.parse(value) as CacheBody & Partial<StoredThreadParsedFileCache>;
    let parsedCacheValue = value;
    let parsedCache: CacheBody = cache;
    if (cache.storage === "file") {
      if (
        (cache.formatVersion !== LEGACY_PARSED_CACHE_FORMAT_VERSION &&
          cache.formatVersion !== PARSED_CACHE_FORMAT_VERSION) ||
        typeof cache.fileName !== "string" ||
        !Number.isSafeInteger(cache.textLength) ||
        (cache.textLength ?? -1) < 0
      ) {
        return null;
      }
      const storedValue = await readThreadFileCacheText(cache.fileName, cache.textLength as number, immediate);
      if (storedValue === null) return null;
      parsedCacheValue = storedValue;
      parsedCache = JSON.parse(storedValue) as CacheBody;
    }
    // ぷにぷに板の旧索引だけは装飾と固定名を区別するため元DATから作り直す。
    if (
      parsedCache.bodySchemaVersion !== PARSED_BODY_SCHEMA_VERSION &&
      (parsedCache.bodySchemaVersion !== PARSED_BODY_SCHEMA_BEFORE_PUNI_NAMES || isPuniBoardUrl(threadUrl))
    )
      return null;
    if (parsedCache.formatVersion === 1) return normalizeStoredPosts(parsedCache.posts) ?? null;
    if (
      parsedCache.formatVersion !== LEGACY_PARSED_CACHE_FORMAT_VERSION &&
      parsedCache.formatVersion !== PARSED_CACHE_FORMAT_VERSION
    ) {
      return null;
    }
    const acceptsInitialLayoutHints =
      parsedCache.formatVersion === PARSED_CACHE_FORMAT_VERSION &&
      parsedCache.initialLayoutHintSchemaVersion === INITIAL_LAYOUT_HINT_SCHEMA_VERSION;
    const posts =
      normalizeStoredPostRows(parsedCache.rows, parsedCache.formatVersion, acceptsInitialLayoutHints) ?? null;
    if (
      posts &&
      acceptsInitialLayoutHints &&
      parsedCache.bodySchemaVersion === PARSED_BODY_SCHEMA_VERSION &&
      canRemember()
    ) {
      rememberSerializedParsedCache(threadUrl, { posts, value: parsedCacheValue });
    }
    return posts;
  } catch {
    return null;
  }
}

/**
 * 初期表示専用の解析済みレスを読み込み、同一URLの進行中I/Oを共有する。
 * @param threadUrl 読み込むスレッドURL。
 * @param immediate 初回表示用の同期ファイル読込を使うか。表示中の更新や背景処理ではfalse。
 * @returns 検証済みの解析済みレス。未保存・破損時はnull。
 */
export async function loadThreadParsedCache(threadUrl: string, immediate = false): Promise<typeParseDat[] | null> {
  const cachedPosts = getCachedThreadParsedDat(threadUrl);
  if (cachedPosts !== null) return cachedPosts;
  await enqueueHistoryOperation.waitForPending();
  return (
    getCachedThreadParsedDat(threadUrl) ??
    parsedReads.read(threadUrl, (canRemember) => loadThreadParsedCacheFromStorage(threadUrl, immediate, canRemember))
  );
}

/** 永続キャッシュを除外する前に旧いメモリと未着手のレイアウト保存を破棄する。 */
async function removeStoredThreadCaches(threadUrls: readonly string[]): Promise<void> {
  if (threadUrls.length === 0) return;
  for (const threadUrl of threadUrls) {
    datReads.invalidate(threadUrl);
    parsedReads.invalidate(threadUrl);
    serializedParsedCacheByUrl.delete(threadUrl);
    forgetThreadDatMemory(threadUrl);
  }
  await enqueueThreadLayoutEstimateRemoval(threadUrls, () =>
    AsyncStorage.multiRemove(threadUrls.flatMap(createThreadCacheKeys)),
  );
  await Promise.all(threadUrls.map((threadUrl) => removeThreadFileCache(threadUrl).catch(() => undefined)));
}

/**
 * スレッドを閲覧履歴へ記録する。既存DATキャッシュは維持する。
 * @param input タイトル・URL・板URL・レス数。
 */
export function recordThreadHistory(input: ThreadHistoryInput): Promise<void> {
  return enqueueHistoryOperation(async () => {
    const current = await loadThreadHistoryRaw();
    const { entries, removedUrls } = updateThreadHistoryIndex(current, input);
    if (removedUrls.length > 0) await removeStoredThreadCaches(removedUrls);
    await AsyncStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(entries));
  });
}

/** 既存の解析済みレスと同じ先頭を共有できる場合は、追加分だけ直列化する。 */
function serializeThreadParsedCache(threadUrl: string, posts: typeParseDat[]): string {
  const previous = serializedParsedCacheByUrl.get(threadUrl);
  if (previous && hasSameStoredPostPrefix(previous.posts, posts)) {
    const appended = appendEncodedStoredPostRows(
      previous.value,
      previous.posts.length,
      posts.slice(previous.posts.length),
    );
    if (appended !== null) return appended;
  }
  return JSON.stringify({
    formatVersion: PARSED_CACHE_FORMAT_VERSION,
    bodySchemaVersion: PARSED_BODY_SCHEMA_VERSION,
    initialLayoutHintSchemaVersion: INITIAL_LAYOUT_HINT_SCHEMA_VERSION,
    rows: encodeStoredPostRows(posts),
  } satisfies StoredThreadParsedCache);
}

/**
 * DATと解析済みレスを永続化し、保存済み世代の参照をまとめて更新する。
 * @returns メモリ保持にも再利用できる直列化済みレス。未解析の場合はundefined。
 */
async function persistThreadCache(threadUrl: string, cache: ThreadDatCache): Promise<string | undefined> {
  const metadata = {
    formatVersion: CACHE_FORMAT_VERSION,
    byteLength: cache.byteLength,
    encoding: cache.encoding,
    updatedAt: cache.updatedAt,
  };
  const parsedCacheValue = cache.posts ? serializeThreadParsedCache(threadUrl, cache.posts) : undefined;
  const files = shouldUseThreadFileCache(THREAD_FILE_CACHE_SUPPORTED)
    ? await writeThreadFileCache(threadUrl, cache.datText, parsedCacheValue)
    : undefined;
  const dat: StoredThreadDatCache | StoredThreadDatFileCache = files
    ? { ...metadata, storage: "file", fileName: files.datFileName, datTextLength: cache.datText.length }
    : { ...metadata, datText: cache.datText };
  const parsedKey = createParsedCacheKey(threadUrl);
  const values: [string, string][] = [[createCacheKey(threadUrl), JSON.stringify(dat)]];
  if (parsedCacheValue !== undefined) {
    const parsed = files?.parsedFileName
      ? JSON.stringify({
          storage: "file",
          fileName: files.parsedFileName,
          textLength: parsedCacheValue.length,
          formatVersion: PARSED_CACHE_FORMAT_VERSION,
        } satisfies StoredThreadParsedFileCache)
      : parsedCacheValue;
    values.push([parsedKey, parsed]);
  }

  await AsyncStorage.multiSet(values);
  if (parsedCacheValue === undefined) await AsyncStorage.removeItem(parsedKey);
  const keptFileNames = files ? [files.datFileName, ...(files.parsedFileName ? [files.parsedFileName] : [])] : [];
  await removeThreadFileCache(threadUrl, keptFileNames).catch(() => undefined);
  return parsedCacheValue;
}

/**
 * DAT本文と取得バイト数を保存し、履歴を更新する。
 * 容量上限を超える場合は履歴だけを残す。
 * @param input タイトル・URL・板URL・レス数。
 * @param cache 保存するDAT本文とバイト数。
 */
export function saveThreadCache(input: ThreadHistoryInput, cache: ThreadDatCache): Promise<void> {
  return enqueueHistoryOperation(async () => {
    const current = await loadThreadHistoryRaw();
    const { entries, removedUrls } = updateThreadHistoryIndex(current, input, cache.datText.length);
    const savedEntry = entries.find((entry) => entry.url === input.url);
    if (removedUrls.length > 0) await removeStoredThreadCaches(removedUrls);

    if (savedEntry?.hasCache) {
      try {
        const parsedCacheValue = await persistThreadCache(input.url, cache);
        datReads.invalidate(input.url);
        parsedReads.invalidate(input.url);
        if (cache.posts && parsedCacheValue) {
          rememberSerializedParsedCache(input.url, { posts: cache.posts, value: parsedCacheValue });
        } else {
          serializedParsedCacheByUrl.delete(input.url);
        }
        const { requiresStorageMigration: _requiresStorageMigration, ...rememberedCache } = cache;
        rememberThreadDatMemoryValue(input.url, rememberedCache);
      } catch {
        savedEntry.hasCache = false;
        savedEntry.cacheTextLength = 0;
        await removeStoredThreadCaches([input.url]).catch(() =>
          removeThreadFileCache(input.url).catch(() => undefined),
        );
      }
    }
    await AsyncStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(entries));
  });
}

/**
 * 指定スレッドのDATキャッシュと閲覧履歴を削除する。
 * @param threadUrl 削除対象のスレッドURL。
 */
export function deleteThreadHistory(threadUrl: string): Promise<void> {
  return deleteThreadHistoryEntries([threadUrl], false);
}

/**
 * 選択した履歴と関連キャッシュを一括削除する。
 * 保存済み履歴がすべて選択済みの場合は、紐付かない古いキャッシュも消去する。
 * @param threadUrls 利用者が削除対象として選択したスレッドURL。
 */
export function deleteSelectedThreadHistory(threadUrls: readonly string[]): Promise<void> {
  return deleteThreadHistoryEntries(threadUrls, true);
}

/** 最新の履歴と選択範囲を同じ保存キュー内で照合し、追加された未選択履歴を保護する。 */
function deleteThreadHistoryEntries(threadUrls: readonly string[], clearAllIfSelected: boolean): Promise<void> {
  const selected = new Set(threadUrls);
  if (selected.size === 0) return Promise.resolve();
  return enqueueHistoryOperation(async () => {
    const history = await loadThreadHistoryRaw();
    const entries = history.filter((entry) => !selected.has(entry.url));
    if (clearAllIfSelected && history.length > 0 && entries.length === 0) {
      await clearThreadHistoryRaw();
      return;
    }
    const urls = [...selected];
    await removeStoredThreadCaches(urls);
    await deleteThreadReadPositions(urls);
    if (entries.length > 0) await AsyncStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(entries));
    else await AsyncStorage.removeItem(HISTORY_STORAGE_KEY);
  });
}

/**
 * 端末保存データを残したまま、再生成可能なスレッド関連メモリを解放する。
 * 実行中のストレージ読込は重複開始を避けるため追跡を維持する。
 */
export function releaseThreadRuntimeMemory(): void {
  datReads.releaseMemory();
  parsedReads.releaseMemory();
  serializedParsedCacheByUrl.clear();
  clearThreadDatMemory();
  clearThreadLayoutEstimateSnapshots();
  clearThreadPresentationContentModels();
  clearResponseLayoutCacheKeys();
}

/**
 * すべての閲覧履歴と関連するDATキャッシュを端末から削除する。
 * 履歴から参照されなくなった古いDATキャッシュも削除対象に含める。
 */
export function clearThreadHistory(): Promise<void> {
  return enqueueHistoryOperation(clearThreadHistoryRaw);
}

/** 履歴キューの所有者が全件消去をそのまま実行する。 */
async function clearThreadHistoryRaw(): Promise<void> {
  datReads.invalidate();
  parsedReads.invalidate();
  releaseThreadRuntimeMemory();
  await enqueueThreadLayoutEstimateRemoval(null, async () => {
    const storedKeys = await AsyncStorage.getAllKeys();
    const historyKeys = storedKeys.filter(
      (key) =>
        key === HISTORY_STORAGE_KEY ||
        key.startsWith(CACHE_STORAGE_KEY_PREFIX) ||
        key.startsWith(PARSED_CACHE_STORAGE_KEY_PREFIX) ||
        key.startsWith(THREAD_LAYOUT_ESTIMATE_STORAGE_KEY_PREFIX),
    );
    if (historyKeys.length > 0) await AsyncStorage.multiRemove(historyKeys);
  });
  await clearThreadReadPositions();
  await clearThreadFileCache().catch(() => undefined);
}
