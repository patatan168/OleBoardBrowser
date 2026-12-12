export type ThreadFileCacheWriteResult = Readonly<{
  datFileName: string;
  parsedFileName?: string;
}>;

/** WebではDAT・解析済みレスを従来のAsyncStorageへ保存する。 */
export const THREAD_FILE_CACHE_SUPPORTED: boolean = false;

/** Webにはネイティブの永続ファイルキャッシュがないため常に未取得を返す。 */
export async function readThreadFileCacheText(
  _fileName: string,
  _expectedLength: number,
  _immediate = false,
): Promise<string | null> {
  return null;
}

/** Webでは呼ばれないネイティブ保存APIの互換実装。 */
export async function writeThreadFileCache(
  _threadUrl: string,
  _datText: string,
  _parsedCacheValue?: string,
): Promise<ThreadFileCacheWriteResult> {
  throw new Error("Webではスレッドのファイルキャッシュを利用できません");
}

/** Webには削除対象のネイティブファイルがない。 */
export async function removeThreadFileCache(
  _threadUrl: string,
  _keptFileNames: readonly string[] = [],
): Promise<void> {}

/** Webには一括削除対象のネイティブファイルがない。 */
export async function clearThreadFileCache(): Promise<void> {}
