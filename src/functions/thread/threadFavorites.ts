import { getThreadViewUrl } from "./responseUrl";

export const FAVORITE_LEVELS = [1, 2, 3, 4, 5] as const;
export type FavoriteLevel = (typeof FAVORITE_LEVELS)[number];
export const FAVORITE_COLORS = {
  1: "#a855d4",
  2: "#51ad73",
  3: "#eabf12",
  4: "#f58b23",
  5: "#e33939",
} as const;

/** 板一覧のDATと履歴の閲覧URLを同じスレッドとして照合する。 */
export function getThreadFavorite(ratings: ReadonlyMap<string, FavoriteLevel>, url: string) {
  if (!ratings.size) return 0;
  return ratings.get(url) ?? ratings.get(getThreadViewUrl(url)) ?? 0;
}
