type Options = {
  schedule: (run: () => void, delay: number) => number;
  cancel: (id: number) => void;
  commit: (deferred: boolean) => void;
  now?: () => number;
};

// 画面を短時間で通過する速度だけを対象にし、減速中の表示を優先する。
const FAST_MEDIA_VELOCITY = 4;
const FAST_MEDIA_IDLE_MS = 80;

/**
 * 高速で通過する画像の新規処理を待たせ、減速を観測した時点で再開する。
 * @param options タイマー予約・取消と、待機状態をReactへ反映する処理。
 * @returns 速度観測と、画面破棄時の予約取消。
 */
export function createFastMediaPreparation({ schedule, cancel, commit, now = () => performance.now() }: Options) {
  let timer: number | null = null;
  let generation = 0;
  let deferred = false;
  let idleDeadline = 0;
  /** 減速や破棄より前の停止タイマーから、次の移動中に画像を開始させない。 */
  const cancelTimer = () => {
    generation += 1;
    if (timer !== null) cancel(timer);
    timer = null;
  };

  /** 通知が続く間は期限だけを更新し、期限を過ぎてから新しい画像処理を許可する。 */
  const waitForIdle = (delay: number) => {
    const current = generation;
    timer = schedule(() => {
      if (current !== generation) return;
      timer = null;
      const remaining = idleDeadline - now();
      if (remaining > 0) {
        waitForIdle(Math.ceil(remaining));
        return;
      }
      deferred = false;
      commit(false);
    }, delay);
  };
  return {
    observe(velocity: number) {
      if (!Number.isFinite(velocity)) return;
      if (Math.abs(velocity) < FAST_MEDIA_VELOCITY) {
        if (!deferred) return;
        cancelTimer();
        deferred = false;
        commit(false);
        return;
      }
      idleDeadline = now() + FAST_MEDIA_IDLE_MS;
      if (!deferred) {
        deferred = true;
        commit(true);
      }
      if (timer === null) waitForIdle(FAST_MEDIA_IDLE_MS);
    },
    cancel: cancelTimer,
  };
}
