/** 登録・更新した項目を末尾に移し、件数上限を超えた古い項目を先頭から取り除く。 */
export function setRecentEntry<K, V>(cache: Map<K, V>, key: K, value: V, limit: number): V {
  cache.delete(key);
  cache.set(key, value);
  if (cache.size > limit) {
    for (const oldest of cache.keys()) {
      cache.delete(oldest);
      if (cache.size <= limit) break;
    }
  }
  return value;
}
