/** 読み込みから書き込みまでの操作を順序付け、失敗後も後続を実行する。 */

/** 同じ保存領域の更新全体を直列化する。処理内で同じキューを再度待たないこと。 */
export function createSerialTaskQueue() {
  let pending: Promise<void> = Promise.resolve();
  const enqueue = <T>(task: () => Promise<T>): Promise<T> => {
    const operation = pending.then(task);
    pending = operation.then(
      () => undefined,
      () => undefined,
    );
    return operation;
  };
  return Object.assign(enqueue, {
    /** 呼び出し時点までに登録された処理の終了を待つ。失敗は各処理の呼出元へ返る。 */
    waitForPending: () => pending,
  });
}
