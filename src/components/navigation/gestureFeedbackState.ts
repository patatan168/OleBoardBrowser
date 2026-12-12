/** ナビゲーション操作の予告と完了表示を管理する。 */
export type GestureAction = "up" | "down" | "back" | "forward";
export type GestureFeedback = { owner: symbol; action: GestureAction; completed: boolean };

/** 取り消しは発行元の予告だけを閉じ、連続して成立した操作には毎回新しい表示期間を与える。 */
export function updateGestureFeedback(
  current: GestureFeedback | null,
  owner: symbol,
  action: GestureAction | null,
  completed = false,
): GestureFeedback | null {
  if (action) return { owner, action, completed };
  return current?.owner === owner && !current.completed ? null : current;
}
