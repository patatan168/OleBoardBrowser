/** 画面への即時反映と、操作順の永続化・保存失敗時の復元を管理する。 */

import { createSerialTaskQueue } from "./serialTaskQueue.ts";

/**
 * 保存処理を直列化し、最新の操作が失敗した場合だけ最後の保存成功値へ戻す。
 * @param initialValue 読み込み前に表示する初期値。
 * @param save 値を保存する関数。失敗は更新の呼び出し元へ伝える。
 * @param publish 確定前の表示更新や失敗時の復元を反映する関数。
 * @returns 表示と保存を同期する操作。
 */
export function createOptimisticSaveQueue<T>(
  initialValue: T,
  save: (value: T) => Promise<unknown>,
  publish: (value: T) => void,
) {
  let current = initialValue;
  let persisted = initialValue;
  let revision = 0;
  let replacedAt = 0;
  const enqueue = createSerialTaskQueue();

  /**
   * 保存済みの値を採用する。バックアップ復元では保存待ちの完了後に呼ぶ。
   * @param value 保存状態と表示状態の両方へ反映する値。
   */
  const replace = (value: T) => {
    replacedAt = ++revision;
    current = persisted = value;
    publish(value);
  };

  /**
   * 新しい値を即時反映し、先行する保存の成否にかかわらず順番に保存する。
   * @param value 今回の操作で保存する値。
   * @returns この値の保存を待つPromise。
   * @throws 保存が失敗した場合。
   */
  const update = (value: T): Promise<void> => {
    const request = ++revision;
    current = value;
    publish(value);
    return enqueue(async () => {
      try {
        await save(value);
        // 置換前の保存結果は、以後の失敗時の復元先にしない。
        if (request > replacedAt) persisted = value;
      } catch (reason) {
        if (revision === request) {
          current = persisted;
          publish(persisted);
        }
        throw reason;
      }
    });
  };

  return {
    getCurrent: () => current,
    update,
    replace,
    /**
     * 初期読み込みが遅れても、開始済みのユーザー操作を上書きしない。
     * @param value 端末から読み込んだ初期値。
     */
    initialize(value: T) {
      if (revision === 0) replace(value);
    },
    /** 呼び出し時点までに受け付けた保存の完了を、失敗も含めて待つ。 */
    waitForPending: enqueue.waitForPending,
  };
}
