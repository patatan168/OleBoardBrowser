const THREAD_FILE_CACHE_NAME_PATTERN = /^[0-9a-f]{16}-[0-9a-z]+-[0-9a-z]+\.(?:dat|json)$/;

/** 文字列をファイル名に使える固定長の16進ハッシュへ変換する。 */
function hashString(value: string, seed: number) {
  let hash = seed;
  for (let index = 0; index < value.length; index += 1) {
    hash = Math.imul(hash ^ value.charCodeAt(index), 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/** スレッドURLごとに衝突しにくいファイル名接頭辞を作成する。 */
export function getThreadFileCachePrefix(threadUrl: string) {
  return `${hashString(threadUrl, 0x811c9dc5)}${hashString(threadUrl, 0x9e3779b9)}-`;
}

/** ネイティブのファイル保存が使える場合は本文サイズにかかわらず選択する。 */
export function shouldUseThreadFileCache(fileCacheSupported: boolean) {
  return fileCacheSupported;
}

/** 保存済み参照がキャッシュ専用ディレクトリ内の安全なファイル名か検証する。 */
export function isThreadFileCacheName(value: unknown): value is string {
  return typeof value === "string" && THREAD_FILE_CACHE_NAME_PATTERN.test(value);
}
