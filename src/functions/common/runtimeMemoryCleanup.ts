type RuntimeMemoryCleanup = () => void;

const runtimeMemoryCleanups = new Map<string, RuntimeMemoryCleanup>();

/**
 * 再生成可能なモジュール内キャッシュの解放処理を登録する。
 * 同じキーの再登録はHot Reload後の古い処理を置き換える。
 * @param key 解放対象を一意に表す固定キー。
 * @param cleanup メモリ参照だけを同期的に破棄する処理。
 * @returns 現在の登録と一致する場合だけ解除する関数。
 */
export function registerRuntimeMemoryCleanup(key: string, cleanup: RuntimeMemoryCleanup): () => void {
  runtimeMemoryCleanups.set(key, cleanup);
  return () => {
    if (runtimeMemoryCleanups.get(key) === cleanup) runtimeMemoryCleanups.delete(key);
  };
}

/** 登録済みの再生成可能キャッシュを解放し、個別の失敗後も残りを継続する。 */
export function releaseRegisteredRuntimeMemory(): void {
  for (const cleanup of runtimeMemoryCleanups.values()) {
    try {
      cleanup();
    } catch {
      // メモリ圧迫時は一つの実装不備で、他のキャッシュ解放まで止めない。
    }
  }
}

/**
 * 警告中の連続した画像キャッシュ破棄と再デコードを抑え、回復後の再発には即応する。
 * @param release 登録済みキャッシュとネイティブメモリを解放する処理。
 * @returns メモリ状態を受け取る定期確認用の関数。
 */
export function createMemoryPressureHandler(release: () => Promise<void>) {
  let nextRelease = 0;
  let pending = false;
  return async (underPressure: boolean, now = Date.now()) => {
    if (!underPressure) {
      nextRelease = 0;
      return;
    }
    if (pending || now < nextRelease) return;
    pending = true;
    nextRelease = now + 60_000;
    try {
      await release();
    } catch {
      // ネイティブ側の一時的な失敗は次回の定期確認で再試行する。
      nextRelease = 0;
    } finally {
      pending = false;
    }
  };
}
