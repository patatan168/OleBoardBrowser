type Options = {
  schedule: (run: () => void, delay: number) => number;
  cancel: (id: number) => void;
  commit: (deferred: boolean) => void;
  now?: () => number;
};

// 画面を短時間で通過する速度だけを対象にし、減速中の表示を優先する。
const FAST_MEDIA_VELOCITY = 4;
const FAST_MEDIA_IDLE_MS = 80;
// つまみで表示範囲が入れ替わる間は、画面外の準備と同じ静止時間を使う。
const VIEWPORT_JUMP_IDLE_MS = 120;

/**
 * 高速移動中の操作欄の準備や動画フレーム生成を待たせ、減速を観測した時点で再開する。
 * @param options タイマー予約・取消と、待機状態をReactへ反映する処理。
 * @returns 速度観測と、画面破棄時の予約取消。
 */
export function createFastMediaPreparation({ schedule, cancel, commit, now = () => performance.now() }: Options) {
  let timer: number | null = null;
  let generation = 0;
  let deferred = false;
  let idleDeadline = 0;
  /** 減速や破棄より前の停止タイマーから、次の移動中に待機を解除しない。 */
  const cancelTimer = () => {
    generation += 1;
    if (timer !== null) cancel(timer);
    timer = null;
  };

  /** 通知が続く間は期限だけを更新し、期限を過ぎてから待機を解除する。 */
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
    observe(velocity: number, jumpsViewport = false) {
      if (!Number.isFinite(velocity)) return;
      if (!jumpsViewport && Math.abs(velocity) < FAST_MEDIA_VELOCITY) {
        if (!deferred) return;
        cancelTimer();
        deferred = false;
        commit(false);
        return;
      }
      const delay = jumpsViewport ? VIEWPORT_JUMP_IDLE_MS : FAST_MEDIA_IDLE_MS;
      const deadline = now() + delay;
      // つまみ移動直後の短いフリックで、前の長い待機期限を引き継がない。
      if (timer !== null && deadline < idleDeadline) cancelTimer();
      idleDeadline = deadline;
      if (!deferred) {
        deferred = true;
        commit(true);
      }
      if (timer === null) waitForIdle(delay);
    },
    cancel: cancelTimer,
  };
}
