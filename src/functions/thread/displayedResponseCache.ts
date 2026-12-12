/** 検索と通常一覧で、レスの参照を表示形状ごとに再利用する。 */
type DisplayedResponseCacheItem = {
  hash: string;
  treeDepth?: number;
  treeParent?: number | null;
  treeIndentLevel?: number;
};

/** 表示形状まで含めたレスキャッシュのキーを返す。 */
export function getDisplayedResponseCacheKey(item: DisplayedResponseCacheItem): string {
  return `${item.hash}:${item.treeDepth ?? 0}:${item.treeParent ?? 0}:${item.treeIndentLevel ?? 0}`;
}

/**
 * 現在表示するレスの参照を再利用し、通常一覧と現在表示に不要な項目を破棄する。
 * @param items 現在表示するレス一覧。
 * @param cache スレッド表示中に共有する参照キャッシュ。
 * @param retainedItems 検索解除時の高速復帰用に残す通常一覧。
 * @returns 同じ表示形状では既存参照を再利用したレス一覧。
 */
export function reuseAndPruneDisplayedResponses<T extends DisplayedResponseCacheItem>(
  items: readonly T[],
  cache: Map<string, T>,
  retainedItems: readonly T[] = [],
): T[] {
  const retainedKeys = new Set(retainedItems.map(getDisplayedResponseCacheKey));
  const displayedItems = items.map((item) => {
    const key = getDisplayedResponseCacheKey(item);
    retainedKeys.add(key);
    const cachedItem = cache.get(key);
    if (cachedItem) return cachedItem;
    cache.set(key, item);
    return item;
  });

  for (const key of cache.keys()) {
    if (!retainedKeys.has(key)) cache.delete(key);
  }
  return displayedItems;
}

/** 通常一覧以外の検索・ツリー表示キャッシュを破棄する。 */
export function pruneDisplayedResponseCache<T extends DisplayedResponseCacheItem>(
  cache: Map<string, T>,
  retainedItems: readonly T[],
): void {
  const retainedKeys = new Set(retainedItems.map(getDisplayedResponseCacheKey));
  for (const key of cache.keys()) {
    if (!retainedKeys.has(key)) cache.delete(key);
  }
}
