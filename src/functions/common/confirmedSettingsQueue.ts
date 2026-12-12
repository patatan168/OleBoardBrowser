/** 保存成功後に確定値を表示し、未読込や保存実値が不明な状態からの上書きを防ぐ。 */
import { createSerialTaskQueue } from "./serialTaskQueue.ts";

/** 即時反映が不要な設定を、読込・保存・失敗後の再同期まで順序付けて管理する。 */
export function createConfirmedSettingsQueue<T>(
  initial: T,
  load: () => Promise<T>,
  save: (value: T) => Promise<T>,
  publish: (value: T) => void,
) {
  const enqueue = createSerialTaskQueue();
  let current = initial;
  let loaded = false;
  let generation = 0;
  const adopt = (value: T) => {
    loaded = true;
    current = value;
    publish(value);
  };
  const invalidate = () => {
    generation += 1;
    loaded = false;
  };
  const read = async () => {
    if (loaded) return;
    const request = generation;
    const value = await load();
    if (request === generation) adopt(value);
  };
  const requireLoaded = async () => {
    try {
      await read();
      if (!loaded) throw new Error("読み込み中に設定が変更されました");
    } catch {
      throw new Error("保存済み設定を読み込めないため変更を保存していません。設定を開き直して再試行してください。");
    }
  };
  return {
    getCurrent: () => current,
    reload: () => enqueue(read),
    /** 復元で端末専用の認証情報を引き継ぐ前に、読込済みであることを保証する。 */
    getLoaded: () =>
      enqueue(async () => {
        await requireLoaded();
        return current;
      }),
    invalidate,
    /** 復元の書込と保存待ちが終了した後、読み戻した実値を採用する。 */
    replace(value: T) {
      generation += 1;
      adopt(value);
    },
    waitForPending: enqueue.waitForPending,
    /** 読込済みの値から始めた編集だけを保存する。待機中に復元された場合は再操作を求める。 */
    update(value: T): Promise<void> {
      const loadedWhenRequested = loaded;
      const request = generation;
      return enqueue(async () => {
        await requireLoaded();
        if (!loadedWhenRequested || request !== generation) {
          throw new Error("保存済み設定を読み直しました。表示内容を確認し、もう一度変更してください。");
        }
        try {
          const saved = await save(value);
          if (request === generation) adopt(saved);
        } catch (reason) {
          if (request === generation) {
            invalidate();
            // 複数領域への部分保存もあるため、古い表示値を保存実値とみなさない。
            await read().catch(() => undefined);
          }
          throw reason;
        }
      });
    },
  };
}
