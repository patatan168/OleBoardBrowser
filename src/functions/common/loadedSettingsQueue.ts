/** 読み込み未完了・失敗時の初期値を、保存済み設定へ上書きしないよう保護する。 */
import { createOptimisticSaveQueue } from "./optimisticSaveQueue.ts";

/** 初期読み込みと再読み込み後の確認を伴う、表示設定の保存キューを作る。 */
export function createLoadedSettingsQueue<T>(
  initial: T,
  load: () => Promise<T>,
  save: (value: T) => Promise<unknown>,
  publish: (value: T) => void,
) {
  const queue = createOptimisticSaveQueue(initial, save, publish);
  let loaded = false;
  let loading: { generation: number; promise: Promise<void> } | null = null;
  let generation = 0;
  let pendingWrites: Promise<void> | undefined;
  const replace = (value: T) => {
    generation += 1;
    loaded = true;
    pendingWrites = undefined;
    queue.replace(value);
  };
  const reload = (): Promise<void> => {
    if (loaded) return Promise.resolve();
    if (loading?.generation === generation) return loading.promise;
    const request = generation;
    let read: Promise<T>;
    try {
      read = pendingWrites ? pendingWrites.then(load) : load();
    } catch (reason) {
      return Promise.reject(reason);
    }
    const promise = read
      .then((value) => {
        if (request !== generation) return;
        replace(value);
      })
      .finally(() => {
        if (loading?.promise === promise) loading = null;
      });
    loading = { generation: request, promise };
    return promise;
  };
  return {
    ...queue,
    replace,
    reload,
    /** 端末専用設定を復元へ引き継ぐ前に、現世代の読込済み実値を取得する。 */
    async getLoaded() {
      await reload();
      if (!loaded) throw new Error("設定を読み込んでいる間に保存内容が変更されました。もう一度お試しください。");
      return queue.getCurrent();
    },
    /** 復元後の実値が不明な場合、次の保存前に読み直す。 */
    invalidate() {
      generation += 1;
      // 既に受け付けた保存が端末へ反映されてから読み直す。
      if (loaded) pendingWrites = queue.waitForPending();
      loaded = false;
    },
    /** 初回読込前の編集は、保存値を表示して利用者が確認できるよう再操作を求める。 */
    async update(value: T) {
      if (!loaded) {
        try {
          await reload();
        } catch {
          throw new Error("保存済み設定を読み込めないため変更を保存していません。設定を開き直して再試行してください。");
        }
        throw new Error("保存済み設定を読み直しました。表示内容を確認し、もう一度変更してください。");
      }
      return queue.update(value);
    },
  };
}
