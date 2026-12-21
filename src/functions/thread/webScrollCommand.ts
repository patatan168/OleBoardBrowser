/** WebのScrollViewが通知する座標を、利用者操作と明示移動の応答に分ける。 */
import { RESPONSE_END_OFFSET_TOLERANCE } from "./responseEndNavigation.ts";
import { SCROLL_GESTURE_IDLE_DELAY_MS } from "./scrollGestureLifecycle.ts";

const ANIMATED_SCROLL_TIMEOUT_MS = 2_000;

/** 一覧ごとの移動命令を管理する。wheel・touchによる割り込みと一覧の破棄時はclearを呼ぶ。 */
export function createWebScrollCommand() {
  let pending: { target: number; timer: ReturnType<typeof setTimeout> } | null = null;

  /** 現在の命令を解除し、残ったタイマーを取り消す。 */
  function clear() {
    if (pending === null) return;
    clearTimeout(pending.timer);
    pending = null;
  }

  return {
    /** 移動元がすでに目標位置なら、scroll通知が来ない場合に備えて次のタスクで解除する。 */
    begin(target: number, observedOffset: number, animated = false) {
      clear();
      // 自動スクロールの1px移動も、次のフレームで届くscroll通知まで命令を保持する。
      const atTarget = observedOffset === target;
      const delay = atTarget ? 0 : animated ? ANIMATED_SCROLL_TIMEOUT_MS : SCROLL_GESTURE_IDLE_DELAY_MS;
      const timer = setTimeout(() => {
        if (pending === command) pending = null;
      }, delay);
      const command = { target, timer };
      pending = command;
    },
    /** 到達した通知までは命令への応答として扱い、到達後は通常のスクロールへ戻す。 */
    observe(offset: number) {
      if (pending === null) return false;
      if (Math.abs(offset - pending.target) <= RESPONSE_END_OFFSET_TOLERANCE) clear();
      return true;
    },
    clear,
  };
}
