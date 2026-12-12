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
