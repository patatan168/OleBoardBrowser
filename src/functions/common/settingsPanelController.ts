/** 設定画面の読込・保存を直列化し、画面を閉じた後の権限確認や読込結果を破棄する。 */
import { createSerialTaskQueue } from "./serialTaskQueue.ts";

export type SettingsPanelState<T> = { value: T | null; busy: boolean; message: string | null };

/** 実値が確認できる間だけ編集を受け付け、保存失敗時は端末の値へ再同期する。 */
export function createSettingsPanelController<T>(
  label: string,
  load: () => Promise<T>,
  save: (value: T, previous: T) => Promise<T>,
  publish: (state: SettingsPanelState<T>) => void,
) {
  const enqueue = createSerialTaskQueue();
  let generation = 0;
  let active = false;
  let state: SettingsPanelState<T> = { value: null, busy: false, message: null };
  const emit = (patch: Partial<SettingsPanelState<T>>) => {
    state = { ...state, ...patch };
    if (active) publish(state);
  };
  const isCurrent = (request: number) => active && generation === request;
  const describe = (reason: unknown, action: string) =>
    reason instanceof Error ? reason.message : `${label}を${action}できませんでした`;

  return {
    /** 再表示・再試行のたびに、前の表示値を破棄して保存実値を読み込む。 */
    open() {
      active = true;
      const request = ++generation;
      emit({ value: null, busy: true, message: null });
      return enqueue(async () => {
        if (!isCurrent(request)) return;
        try {
          const value = await load();
          if (isCurrent(request)) emit({ value });
        } catch (reason) {
          if (isCurrent(request)) emit({ message: describe(reason, "読み込み") });
        } finally {
          if (isCurrent(request)) emit({ busy: false });
        }
      });
    },
    close() {
      active = false;
      generation += 1;
      state = { value: null, busy: false, message: null };
    },
    setMessage(message: string | null) {
      emit({ message });
    },
    /** 権限確認も含めて連打を防ぎ、確認中に画面が閉じられた場合は保存しない。 */
    update(value: T, prepare?: () => Promise<void>): Promise<boolean> {
      if (!active || state.busy || state.value === null) return Promise.resolve(false);
      const request = generation;
      const previous = state.value;
      emit({ busy: true, message: null });
      return enqueue(async () => {
        let attemptedSave = false;
        try {
          if (!isCurrent(request)) return false;
          await prepare?.();
          if (!isCurrent(request)) return false;
          attemptedSave = true;
          const saved = await save(value, previous);
          if (isCurrent(request)) emit({ value: saved });
          return true;
        } catch (reason) {
          if (!isCurrent(request)) return false;
          if (attemptedSave) {
            // 書込後のOS登録だけが失敗した場合も、保存済み設定を表示する。
            const actual = await load().catch(() => null);
            if (!isCurrent(request)) return false;
            emit({ value: actual });
          }
          emit({ message: describe(reason, "保存") });
          return false;
        } finally {
          if (isCurrent(request)) emit({ busy: false });
        }
      });
    },
  };
}
