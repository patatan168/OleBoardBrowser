/** リスト内の長文追加・メディア解放が、同一フレームの処理予算を共有する。 */
type Task = { key: string; run: () => void };
/** 可視・進行方向・後方の順序と、その帯内での画面からの距離。 */
export type ResponseBodyTaskPriority = readonly [tier: number, distance: number];
// 60Hzで次の描画までに1.5フレーム以上かかったら、画面外の追加だけを絞る。
const SLOW_FRAME_MS = 25;

type SchedulerOptions = {
  requestFrame: (run: (timestamp: number) => void) => number;
  cancelFrame: (id: number) => void;
  getPriority: (key: string) => ResponseBodyTaskPriority;
  maximumTasks?: number;
};

export type ResponseBodyFrameScheduler = ReturnType<typeof createResponseBodyFrameScheduler>;

/** 現在の論理座標から可視本文、進行方向の近傍、後方の順に優先度を求める。 */
export function resolveResponseBodyTaskPriority(
  start: number,
  end: number,
  offset: number,
  viewportHeight: number,
  velocity: number,
): ResponseBodyTaskPriority {
  const viewport = Math.max(1, viewportHeight);
  if (end > offset && start < offset + viewport) return [0, 0];
  const before = end <= offset;
  const distance = Math.max(0, before ? offset - end : start - offset - viewport);
  const ahead = Math.abs(velocity) < 0.05 || (velocity < 0 ? before : !before);
  return [ahead ? 1 : 2, distance];
}

/**
 * 実行時点の表示位置で優先度を取り直す、リスト単位のフレームキューを作る。
 * @param options フレーム予約・取消、位置から求める優先度、1フレームの追加上限。
 * @returns 処理の登録と取消、unmount時の全予約破棄を行うキュー。
 */
export function createResponseBodyFrameScheduler({
  requestFrame,
  cancelFrame,
  getPriority,
  maximumTasks = 4,
}: SchedulerOptions) {
  const tasks = new Set<Task>();
  const limit = Math.max(1, Math.floor(maximumTasks) || 1);
  let frame: number | null = null;
  let lastFrameTime: number | undefined;
  /** 再登録された処理は次フレームへ送り、可視本文から待ち順に進める。 */
  function flush(timestamp: number) {
    frame = null;
    const late = lastFrameTime !== undefined && timestamp - lastFrameTime >= SLOW_FRAME_MS;
    lastFrameTime = timestamp;
    // 同順位の登録順を保ちながら、今回実行できる上位だけを残す。
    const selected: { task: Task; priority: ResponseBodyTaskPriority }[] = [];
    for (const task of tasks) {
      const priority = getPriority(task.key);
      let position = selected.length;
      while (position > 0) {
        const previous = selected[position - 1].priority;
        if (previous[0] < priority[0] || (previous[0] === priority[0] && previous[1] <= priority[1])) break;
        position -= 1;
      }
      if (position >= limit) continue;
      if (selected.length === limit) selected.pop();
      selected.splice(position, 0, { task, priority });
    }
    try {
      let ran = false;
      for (const { task, priority } of selected) {
        // 遅延中も可視本文は通常どおり進める。画面外しか残っていなければ先頭1件を進める。
        if (late && ran && priority[0] > 0) break;
        if (!tasks.delete(task)) continue;
        ran = true;
        task.run();
      }
    } finally {
      schedule();
    }
  }
  /** 残りの処理がある場合だけ、共有フレームを一つ予約する。 */
  function schedule() {
    if (!tasks.size) lastFrameTime = undefined;
    else if (frame === null) frame = requestFrame(flush);
  }
  return {
    /** 本文1ブロック分を登録し、セル破棄時に呼べる取消関数を返す。 */
    enqueue(key: string, run: () => void) {
      const task = { key, run };
      tasks.add(task);
      schedule();
      return () => {
        tasks.delete(task);
        if (tasks.size === 0 && frame !== null) {
          cancelFrame(frame);
          frame = null;
          lastFrameTime = undefined;
        }
      };
    },
    /** 旧セルの処理とフレーム予約をすべて破棄する。再mount後の登録は受け付ける。 */
    dispose() {
      if (frame !== null) cancelFrame(frame);
      frame = null;
      lastFrameTime = undefined;
      tasks.clear();
    },
  };
}
