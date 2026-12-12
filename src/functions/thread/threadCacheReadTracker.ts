/** 同じURLへの永続キャッシュ読込を共有し、更新後の古い読込結果を破棄する。 */

/** 進行中の読込だけを追跡する。メモリ解放後は結果を呼出元へ返しても再保持しない。 */
export function createThreadCacheReadTracker<T>() {
  const pending = new Map<string, { result: Promise<T | null>; canRemember: boolean }>();

  return {
    /** 進行中の読込結果を共有し、無効化された世代はキャッシュなしとして扱う。 */
    read(url: string, load: (canRemember: () => boolean) => Promise<T | null>): Promise<T | null> {
      const current = pending.get(url);
      if (current) return current.result;
      const result: Promise<T | null> = Promise.resolve()
        .then(() => load(() => pending.get(url) === request && request.canRemember))
        .then((value) => (pending.get(url) === request ? value : null))
        .finally(() => {
          if (pending.get(url) === request) pending.delete(url);
        });
      const request = { result, canRemember: true };
      pending.set(url, request);
      return result;
    },

    /** 更新・削除したURLに対する旧世代を破棄する。URL省略時は全世代を破棄する。 */
    invalidate(url?: string): void {
      if (url === undefined) pending.clear();
      else pending.delete(url);
    },

    /** 進行中の共有を維持し、読込結果をメモリへ再登録させない。 */
    releaseMemory(): void {
      for (const read of pending.values()) read.canRemember = false;
    },
  };
}
