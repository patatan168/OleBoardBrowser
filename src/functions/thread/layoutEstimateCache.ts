// 削除済みの先頭を毎回探索せず、再登録されたキーもMapの挿入順で辿る。
const evictionCursors = new WeakMap<Map<string, number>, MapIterator<string>>();

/**
 * レイアウトキーごとの高さ推定をLRU順で再利用し、上限を超えた古い値を破棄する。
 * @param cache 呼び出し元が保持する高さ推定キャッシュ。
 * @param key 幅・表示設定・レス内容を含むレイアウトキー。
 * @param calculate 未保存時に高さを計算する関数。
 * @param maximumEntries 保持する最大件数。
 * @returns 1以上へ正規化した高さ推定値。
 */
export function getOrCreateLayoutEstimate(
  cache: Map<string, number>,
  key: string,
  calculate: () => number,
  maximumEntries: number,
) {
  const cached = cache.get(key);
  if (cached !== undefined) {
    cache.delete(key);
    cache.set(key, cached);
    return cached;
  }

  const calculated = calculate();
  const estimate = Number.isFinite(calculated) ? Math.max(1, calculated) : 1;
  cache.set(key, estimate);
  const limit = Math.max(1, Math.floor(maximumEntries));
  if (cache.size <= limit) return estimate;
  let cursor = evictionCursors.get(cache);
  if (!cursor) {
    cursor = cache.keys();
    evictionCursors.set(cache, cursor);
  }
  while (cache.size > limit) {
    const oldestKey = cursor.next().value;
    if (oldestKey === undefined) break;
    cache.delete(oldestKey);
  }
  return estimate;
}
