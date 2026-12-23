/** 同時呼び出しと初期化成功後は結果を共有し、失敗後は次の呼び出しでやり直す。 */
export function createSharedInitialization<T>(initialize: () => Promise<T>) {
  let pending: Promise<T> | undefined;
  return () => {
    pending ??= initialize().catch((error) => {
      pending = undefined;
      throw error;
    });
    return pending;
  };
}
