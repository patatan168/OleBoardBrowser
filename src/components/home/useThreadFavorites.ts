import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useState } from "react";
import { createLoadedSettingsQueue } from "@/functions/common/loadedSettingsQueue";
import { parseStoredSettingsJson } from "@/functions/common/parseStoredSettingsJson";
import { getThreadViewUrl } from "@/functions/thread/responseUrl";
import { FAVORITE_LEVELS, type FavoriteLevel } from "@/functions/thread/threadFavorites";

const STORAGE_KEY = "thread-favorites-v1";
type Preferences = { ratings: ReadonlyMap<string, FavoriteLevel>; favoriteOrder: boolean };
const initial: Preferences = { ratings: new Map(), favoriteOrder: false };

/** 閲覧履歴の削除から独立して、星と並び順を端末から読み込む。 */
async function load(): Promise<Preferences> {
  const value = await AsyncStorage.getItem(STORAGE_KEY);
  if (value === null) return initial;
  const data = parseStoredSettingsJson(value, "object", "スレッドのお気に入り") as Record<string, unknown>;
  const ratings = new Map<string, FavoriteLevel>();
  if (!Array.isArray(data.ratings)) throw new Error("星の保存形式を確認できませんでした");
  for (const pair of data.ratings) {
    if (!Array.isArray(pair) || typeof pair[0] !== "string" || !FAVORITE_LEVELS.includes(pair[1])) {
      throw new Error("星の保存形式を確認できませんでした");
    }
    ratings.set(pair[0], pair[1]);
  }
  return { ratings, favoriteOrder: data.favoriteOrder === true };
}

/** 星と履歴の並び順を一覧へ反映し、変更順に永続化する。 */
export function useThreadFavorites(reportError: (summary: string, detail: string) => void) {
  const [preferences, publish] = useState(initial);
  const [queue] = useState(() =>
    createLoadedSettingsQueue(
      initial,
      load,
      ({ ratings, favoriteOrder }) =>
        AsyncStorage.setItem(STORAGE_KEY, JSON.stringify({ ratings: [...ratings], favoriteOrder })),
      publish,
    ),
  );
  useEffect(() => {
    void queue
      .reload()
      .catch(() => reportError("スレッドのお気に入りを読み込めませんでした", "端末の保存データを確認してください"));
  }, [queue, reportError]);

  /** 保存に失敗した操作を通知し、表示の復元は保存キューに委ねる。 */
  function update(next: Preferences) {
    void queue
      .update(next)
      .catch((error: unknown) =>
        reportError(
          "お気に入り設定を保存できませんでした",
          error instanceof Error ? error.message : "再度お試しください",
        ),
      );
  }
  /** 0で登録を解除し、1〜5で指定スレッドの星を置き換える。 */
  function setRating(url: string, level: FavoriteLevel | 0) {
    const current = queue.getCurrent();
    const ratings = new Map(current.ratings);
    const key = getThreadViewUrl(url);
    if (level) ratings.set(key, level);
    else ratings.delete(key);
    update({ ...current, ratings });
  }
  /** 履歴の時刻順と星順を切り替える。 */
  function setFavoriteOrder(favoriteOrder: boolean) {
    const current = queue.getCurrent();
    if (current.favoriteOrder !== favoriteOrder) update({ ...current, favoriteOrder });
  }
  return { ...preferences, setRating, setFavoriteOrder };
}
