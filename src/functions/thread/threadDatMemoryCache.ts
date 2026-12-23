import type { typeParseDat } from "@/functions/dat/parseDat";
import type { EncodingHint } from "../common/boardEncoding.ts";
import { trimThreadMemoryCache } from "./threadMemoryCacheBudget.ts";

export type ThreadDatMemoryValue = Readonly<{
  datText: string;
  byteLength: number;
  encoding?: EncodingHint;
  updatedAt: number;
  posts?: typeParseDat[];
  requiresFullRefresh?: boolean;
  requiresStorageMigration?: boolean;
}>;

type ThreadDatMemoryEntry = {
  cache?: ThreadDatMemoryValue;
  datText: string;
  posts?: typeParseDat[];
};

const threadDatMemoryCache = new Map<string, ThreadDatMemoryEntry>();

/** 指定スレッドをLRU末尾へ移し、保持上限を超えた古いスレッドを破棄する。 */
function rememberEntry(threadUrl: string, entry: ThreadDatMemoryEntry) {
  threadDatMemoryCache.delete(threadUrl);
  threadDatMemoryCache.set(threadUrl, entry);
  trimThreadMemoryCache(threadDatMemoryCache, (item) => [item.datText.length, item.posts?.length ?? 0]);
}

/**
 * 同一プロセスで直近に読み書きしたDATキャッシュを取得する。
 * @param threadUrl スレッドを一意に識別するURL。
 * @returns 保存内容と同期済みのDAT。未保持の場合はnull。
 */
export function getThreadDatMemoryValue(threadUrl: string): ThreadDatMemoryValue | null {
  const entry = threadDatMemoryCache.get(threadUrl);
  if (!entry?.cache) return null;
  rememberEntry(threadUrl, entry);
  return entry.cache;
}

/**
 * ストレージへ読み書きしたDATを同一プロセスの再オープン用に保持する。
 * @param threadUrl スレッドを一意に識別するURL。
 * @param cache ストレージと同期したDAT。
 */
export function rememberThreadDatMemoryValue(threadUrl: string, cache: ThreadDatMemoryValue): void {
  const current = threadDatMemoryCache.get(threadUrl);
  rememberEntry(threadUrl, {
    cache,
    datText: cache.datText,
    posts: cache.posts ?? (current?.datText === cache.datText ? current.posts : undefined),
  });
}

/**
 * DAT本文が完全一致する場合だけ、前回の解析済みレス配列を取得する。
 * @param threadUrl スレッドを一意に識別するURL。
 * @param datText 解析対象のDAT本文。
 * @returns 再利用できるレス配列。本文が変わった場合はnull。
 */
export function getParsedThreadDatMemory(threadUrl: string, datText: string): typeParseDat[] | null {
  const entry = threadDatMemoryCache.get(threadUrl);
  if (!entry?.posts || entry.datText !== datText) return null;
  rememberEntry(threadUrl, entry);
  return entry.posts;
}

/** 完全な行だけで構成される既知のDATに追記された場合、解析済み部分を返す。 */
export function getParsedThreadDatPrefix(threadUrl: string, datText: string) {
  const entry = threadDatMemoryCache.get(threadUrl);
  if (
    !entry?.posts?.length ||
    entry.cache?.requiresFullRefresh ||
    entry.datText.length >= datText.length ||
    !entry.datText.endsWith("\n") ||
    !datText.startsWith(entry.datText)
  )
    return null;
  return { datText: entry.datText, posts: entry.posts };
}

/**
 * 読み込み処理が保持するDATと取得本文が一致する場合、LRU状態に依存せず解析済みレスを返す。
 * @param cachedDatText 読み込み開始時に取得した保存済みDAT。
 * @param cachedPosts 保存済みDATに対応する解析済みレス。
 * @param nextDatText 更新取得で返されたDAT全文。
 * @returns 本文が完全一致する解析済みレス。一致しない場合はnull。
 */
export function reuseParsedThreadDatForUnchangedText(
  cachedDatText: string,
  cachedPosts: typeParseDat[],
  nextDatText: string,
): typeParseDat[] | null {
  return cachedPosts.length > 0 && cachedDatText === nextDatText ? cachedPosts : null;
}

/**
 * 解析済みレスを元のDAT本文と組にして保持する。
 * @param threadUrl スレッドを一意に識別するURL。
 * @param datText 解析元のDAT本文。
 * @param posts 解析済みレス配列。
 */
export function rememberParsedThreadDatMemory(threadUrl: string, datText: string, posts: typeParseDat[]): void {
  const current = threadDatMemoryCache.get(threadUrl);
  rememberEntry(threadUrl, {
    cache: current?.datText === datText ? current.cache : undefined,
    datText,
    posts,
  });
}

/** 指定スレッドのDATと解析結果をプロセスメモリから破棄する。 */
export function forgetThreadDatMemory(threadUrl: string): void {
  threadDatMemoryCache.delete(threadUrl);
}

/** すべてのDATと解析結果をプロセスメモリから破棄する。 */
export function clearThreadDatMemory(): void {
  threadDatMemoryCache.clear();
}
