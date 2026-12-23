/** 本文・メディアの派生キャッシュを保持し、解析条件の変更時だけ再生成する。 */

import type { ResponseBodyToken } from "@/functions/thread/responseBodyTokens";
import type { MediaLink } from "../../functions/media/mediaUrl.ts";
import { getConfiguredThreadMemoryCacheLimit } from "../../functions/thread/threadMemoryCacheBudget.ts";
import type { BodyTokenCache, MediaLinkCache, ResponseDisplay } from "./responseContentTypes";

export const THREAD_LAZY_CACHE_ENTRY_LIMIT = 192;

export type ResponseDisplayCacheEntry = ResponseDisplay & {
  sourceBody: string;
  whitespaceSettingsKey: string;
};

/** 再マウント時に本文派生値をまとめて再利用する、表示設定付きのレス基礎モデル。 */
export type ResponseRenderModelCacheEntry = {
  targetLimit: number;
  asciiArtEnabled: boolean;
  longResponseCollapsed: boolean;
  bodyFontSize: number;
  bodyLineHeight: number;
  bodyTokenChunks: readonly (readonly ResponseBodyToken[])[];
  bodyTopMargin: number;
  displayBody: string;
  estimatedBodyHeight: number;
  knownBoardUrls: ReadonlySet<string>;
  knownWacchois: ReadonlySet<string>;
  mediaLinks: readonly MediaLink[];
  responseBodyWidth: number;
  sourceBody: string;
};

export type ThreadPresentationLazyCache = {
  bodyTokens: BodyTokenCache;
  mediaLinks: MediaLinkCache;
  responseDisplays: Map<string, ResponseDisplayCacheEntry>;
  responseRenderModels: Map<string, ResponseRenderModelCacheEntry>;
};

const lazyCacheByUrl = new Map<string, ThreadPresentationLazyCache>();

/** 開いた画面のrefからも古い本文やトークンを解放できるよう、Map自体を空にする。 */
export function releaseLazyEntries(cache: ThreadPresentationLazyCache): void {
  cache.bodyTokens.entries.clear();
  cache.bodyTokens.knownBoardUrls = null;
  cache.bodyTokens.knownWacchois = null;
  cache.mediaLinks.clear();
  cache.responseDisplays.clear();
  cache.responseRenderModels.clear();
}

/** バックグラウンド移行時に、再生成可能な本文派生キャッシュを破棄する。 */
export function clearThreadPresentationLazyCaches(): void {
  for (const cache of lazyCacheByUrl.values()) releaseLazyEntries(cache);
  lazyCacheByUrl.clear();
}

/** 直近スレッドの遅延生成済み本文モデルを返し、再表示時の再計算を省く。 */
export function getThreadPresentationLazyCache(threadUrl: string): ThreadPresentationLazyCache {
  const cached = lazyCacheByUrl.get(threadUrl);
  if (cached) {
    lazyCacheByUrl.delete(threadUrl);
    lazyCacheByUrl.set(threadUrl, cached);
    return cached;
  }
  const created: ThreadPresentationLazyCache = {
    bodyTokens: { knownBoardUrls: null, knownWacchois: null, entries: new Map() },
    mediaLinks: new Map(),
    responseDisplays: new Map(),
    responseRenderModels: new Map(),
  };
  lazyCacheByUrl.set(threadUrl, created);
  while (lazyCacheByUrl.size > getConfiguredThreadMemoryCacheLimit()) {
    const oldestUrl = lazyCacheByUrl.keys().next().value;
    if (oldestUrl === undefined) break;
    lazyCacheByUrl.delete(oldestUrl);
  }
  return created;
}

/** 使用したレスをLRU末尾へ移し、スレッドごとの保持件数を制限する。 */
export function rememberThreadLazyCacheEntry<T>(cache: Map<string, T>, key: string, value: T): T {
  cache.delete(key);
  cache.set(key, value);
  while (cache.size > THREAD_LAZY_CACHE_ENTRY_LIMIT) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey === undefined) break;
    cache.delete(oldestKey);
  }
  return value;
}

/** 文字列集合が別オブジェクトでも、内容が同じなら再利用可能と判定する。 */
export function hasSameKnownStrings(left: ReadonlySet<string> | null, right: ReadonlySet<string>): boolean {
  if (left === right) return true;
  if (!left || left.size !== right.size) return false;
  for (const value of right) {
    if (!left.has(value)) return false;
  }
  return true;
}
