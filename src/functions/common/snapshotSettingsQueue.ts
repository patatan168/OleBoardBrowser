/** 一覧画面が編集を始めた時点の保存値を保持し、古い一覧による全置換を防ぐ。 */
import { createConfirmedSettingsQueue } from "./confirmedSettingsQueue.ts";

/** 読込済み一覧の保存を一件ずつ受け付け、保存時にも表示元の値を照合する。 */
export function createSnapshotSettingsQueue<T>(
  initial: T,
  load: () => Promise<T>,
  save: (value: T, expected: T) => Promise<T>,
  publish: (value: T) => void,
) {
  let expected = initial;
  let saving = false;
  const queue = createConfirmedSettingsQueue(initial, load, (value) => save(value, expected), publish);
  return {
    ...queue,
    async update(value: T, displayed: T) {
      if (saving) throw new Error("保存中です。完了後にもう一度操作してください。");
      saving = true;
      expected = displayed;
      try {
        await queue.update(value);
      } finally {
        saving = false;
      }
    },
  };
}
