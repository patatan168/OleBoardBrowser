/** 端末RAMに応じたスレッドの実行時キャッシュ上限を決める。 */
const GIBIBYTE = 1024 ** 3;

/** RAMが不明な端末では控えめな上限を使い、最大4スレッドまで保持する。 */
export function getThreadMemoryCacheLimit(memoryBytes: number | null): number {
  if (memoryBytes === null || !Number.isFinite(memoryBytes)) return 2;
  if (memoryBytes < 4 * GIBIBYTE) return 1;
  if (memoryBytes < 6 * GIBIBYTE) return 2;
  if (memoryBytes < 8 * GIBIBYTE) return 3;
  return 4;
}

let configuredThreadMemoryCacheLimit = 4;

/** アプリ起動時に端末RAMから共通上限を設定する。 */
export function configureThreadMemoryCacheLimit(memoryBytes: number | null): void {
  configuredThreadMemoryCacheLimit = getThreadMemoryCacheLimit(memoryBytes);
}

/** 現在の端末に設定されたキャッシュ上限を返す。 */
export function getConfiguredThreadMemoryCacheLimit(): number {
  return configuredThreadMemoryCacheLimit;
}

/**
 * 直近の1件を残し、本文量・レス数・端末別件数のいずれかを超えたら古い順に外す。
 * 1枠は約100万UTF-16コード単位、通常スレッド2本分の2000レスを目安とする。
 * @param cache アクセス時に末尾へ移動済みのキャッシュ。
 * @param measure 本文の長さとレス数を全件再走査せずに返す関数。
 * @param maxEntries キャッシュ固有の件数上限。
 */
export function trimThreadMemoryCache<T>(
  cache: Map<string, T>,
  measure: (entry: T) => readonly [number, number],
  maxEntries = configuredThreadMemoryCacheLimit,
): void {
  if (cache.size <= 1) return;
  const limit = Math.min(maxEntries, configuredThreadMemoryCacheLimit);
  let characters = 0;
  let posts = 0;
  for (const entry of cache.values()) {
    const [length, count] = measure(entry);
    characters += length;
    posts += count;
  }
  for (const [key, entry] of cache) {
    if (cache.size <= 1 || (cache.size <= limit && characters <= limit * 1024 ** 2 && posts <= limit * 2000)) break;
    const [length, count] = measure(entry);
    characters -= length;
    posts -= count;
    cache.delete(key);
  }
}
