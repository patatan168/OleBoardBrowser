/** 左右スワイプの履歴操作と保存値の正規化。 */

export const HISTORY_SWIPE_ACTION_OPTIONS = [
  { value: "none", label: "なし" },
  { value: "back", label: "戻る" },
  { value: "forward", label: "進む" },
] as const;

export type HistorySwipeAction = (typeof HISTORY_SWIPE_ACTION_OPTIONS)[number]["value"];
export type HistorySwipeMapping = Readonly<Record<"left" | "right", HistorySwipeAction>>;

export const MIN_HISTORY_SWIPE_DISTANCE = 24;
export const MAX_HISTORY_SWIPE_DISTANCE = 120;
export const HISTORY_SWIPE_DISTANCE_STEP = 4;
export const DEFAULT_HISTORY_SWIPE_DISTANCE = 44;

export const DEFAULT_HISTORY_SWIPE_MAPPING: HistorySwipeMapping = { left: "none", right: "none" };

/** 旧設定と未知の操作を無効扱いにし、有効な方向は個別に復元する。 */
export function normalizeHistorySwipeMapping(value: unknown): HistorySwipeMapping {
  if (!value || typeof value !== "object") return DEFAULT_HISTORY_SWIPE_MAPPING;
  const { left, right } = value as Partial<Record<keyof HistorySwipeMapping, unknown>>;
  return {
    left: left === "back" || left === "forward" ? left : "none",
    right: right === "back" || right === "forward" ? right : "none",
  };
}
