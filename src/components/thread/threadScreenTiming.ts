/** スレッド画面の操作待機時間とタイマー解除を提供する。 */
export const READ_POSITION_SAVE_DELAY = 300;
export const READ_POSITION_END_TOLERANCE = 1;
export const INITIAL_END_RESTORE_FALLBACK_DELAY = 2_000;
export const POST_DAT_REFRESH_RETRY_DELAYS = [250, 750, 1_500, 3_000, 5_000] as const;
export const READ_POSITION_IDLE_TIMEOUT = 750;

export const PULL_UP_SETTLE_TOLERANCE = 1;
export const PULL_UP_SETTLE_FALLBACK_DELAY = 220;
export const EDGE_NAVIGATION_MAX_SCROLL_SPEED = 1_600;
export const EDGE_NAVIGATION_SCROLL_SAMPLE_MAX_AGE = 140;
export const MEDIA_GESTURE_PRESS_SUPPRESSION_DELAY = 400;

export const SEARCH_RESTORE_KEYBOARD_FALLBACK_DELAY = 500;
export const SEARCH_RESTORE_VIEWPORT_SETTLE_DELAY = 64;
export const SEARCH_RESTORE_COMPLETION_FALLBACK_DELAY = 2_000;

export type IdleCallbackScheduler = (callback: () => void, options?: { timeout: number }) => number;
export type IdleCallbackCanceller = (handle: number) => void;

/**
 * 指定されたタイマーを停止し、参照を初期化する。
 *
 * @param timerRef - 停止対象のタイマー参照。
 */
export function clearTimer(timerRef: { current: ReturnType<typeof setTimeout> | null }) {
  if (timerRef.current) clearTimeout(timerRef.current);
  timerRef.current = null;
}
