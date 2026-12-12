export const MAX_THREAD_CACHE_CHARACTERS = 5_000_000;

export type ThreadCacheRetentionEntry = Readonly<{
  url: string;
  hasCache: boolean;
  cacheTextLength: number;
}>;

/**
 * 履歴順を保ったまま、DAT合計容量を超えた古いキャッシュのURLを選ぶ。
 * @param entries 新しい順に並んだ履歴。
 * @param maxCacheCharacters 保持できるDAT本文の合計文字数。
 * @returns 保持対象の履歴と削除するキャッシュURL。
 */
export function trimThreadCacheEntries<T extends ThreadCacheRetentionEntry>(
  entries: readonly T[],
  maxCacheCharacters = MAX_THREAD_CACHE_CHARACTERS,
) {
  const kept = entries.slice();
  const removedUrls: string[] = [];
  let cacheCharacters = kept.reduce((total, entry) => total + (entry.hasCache ? entry.cacheTextLength : 0), 0);
  for (let index = kept.length - 1; index >= 0 && cacheCharacters > maxCacheCharacters; index -= 1) {
    const entry = kept[index];
    if (!entry.hasCache) continue;
    cacheCharacters -= entry.cacheTextLength;
    removedUrls.push(entry.url);
    kept[index] = { ...entry, hasCache: false, cacheTextLength: 0 };
  }
  return { entries: kept, removedUrls };
}
