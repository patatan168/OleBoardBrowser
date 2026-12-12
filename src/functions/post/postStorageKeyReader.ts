/** 投稿データの暗号鍵の取得を、同じ実行環境内の読み書きで共有する。 */

/**
 * 最初の取得を共有し、成功した鍵は以後も再利用する。失敗した場合は次の呼び出しで読み直す。
 * @param readKey 保存先から鍵を取得する処理。最初の呼び出しが書き込みのときだけ鍵の新規作成を許す。
 */
export function createPostStorageKeyReader<Key>(readKey: (create: boolean) => Promise<Key>) {
  let pending: Promise<Key> | undefined;
  return async (create: boolean): Promise<Key> => {
    pending ??= readKey(create);
    const operation = pending;
    try {
      return await operation;
    } catch (error) {
      if (pending === operation) pending = undefined;
      throw error;
    }
  };
}
