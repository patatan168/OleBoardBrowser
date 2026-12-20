export type ThreadDatUpdatePriority = "background" | "foreground";

type PendingUpdate = {
  priority: ThreadDatUpdatePriority;
  run: (signal: AbortSignal) => Promise<void>;
};

type ThreadUpdateState = {
  active: { priority: ThreadDatUpdatePriority; controller: AbortController } | null;
  pending: PendingUpdate[];
};

const states = new Map<string, ThreadUpdateState>();

function startNextUpdate(threadUrl: string, state: ThreadUpdateState) {
  if (state.active) return;
  const next = state.pending.shift();
  if (!next) {
    states.delete(threadUrl);
    return;
  }
  const controller = new AbortController();
  state.active = { priority: next.priority, controller };
  void next.run(controller.signal).finally(() => {
    state.active = null;
    startNextUpdate(threadUrl, state);
  });
}

/**
 * 同一スレッドのDAT更新を直列化する。画面取得は待機中のバックグラウンド取得より優先し、実行中なら中断する。
 * @param threadUrl 更新対象のスレッドURL。
 * @param priority 画面取得またはバックグラウンド取得の優先度。
 * @param operation 排他区間で行う処理。signalは画面取得によるバックグラウンド処理の中断を通知する。holdUntilへ渡した保存処理も排他完了まで待機する。
 * @returns operationの結果。
 */
export function runThreadDatUpdateExclusive<T>(
  threadUrl: string,
  priority: ThreadDatUpdatePriority,
  operation: (signal: AbortSignal, holdUntil: (completion: Promise<unknown>) => void) => Promise<T>,
): Promise<T> {
  let state = states.get(threadUrl);
  if (!state) {
    state = { active: null, pending: [] };
    states.set(threadUrl, state);
  }

  const request = new Promise<T>((resolve, reject) => {
    const pendingUpdate: PendingUpdate = {
      priority,
      run: async (signal) => {
        const completions: Promise<unknown>[] = [];
        try {
          resolve(
            await operation(signal, (completion) => {
              // 取得が続いている間に保存が失敗しても、登録時点で拒否を処理する。
              completions.push(completion.catch(() => undefined));
            }),
          );
        } catch (reason) {
          reject(reason);
        } finally {
          await Promise.all(completions);
        }
      },
    };
    const firstBackgroundIndex = state.pending.findIndex((item) => item.priority === "background");
    if (priority === "foreground" && firstBackgroundIndex >= 0) {
      state.pending.splice(firstBackgroundIndex, 0, pendingUpdate);
    } else {
      state.pending.push(pendingUpdate);
    }
  });

  if (priority === "foreground" && state.active?.priority === "background") {
    state.active.controller.abort();
  }
  startNextUpdate(threadUrl, state);
  return request;
}
