/** メディア種別に依存せず、古いディスクファイルを件数・容量の範囲へ整理する。 */
type CacheDiskFile = {
  readonly uri: string;
  readonly size: number;
  readonly modificationTime: number | null | undefined;
  delete(): void;
};
type PruningPolicy = { maximumBytes: number; maximumEntries: number; protectedUri?: string };
type CacheDiskDirectory = {
  info(): { exists: boolean; size?: number | null; files?: readonly string[] };
  list(): unknown[];
};

/**
 * 全内容のネイティブ集計が上限内なら、ファイルごとの同期呼び出しを省く。
 * @remarks 仮ファイルや子ディレクトリも含む集計を使い、超過・集計不能時だけ従来の整理へ進む。
 * @param directory 容量と直下の名前をまとめて取得できるキャッシュディレクトリ。
 * @param policy 容量・件数の上限と削除から保護するURI。
 * @param isCacheFile 整理対象の完成済みファイルを選ぶ判定。
 */
export function pruneDiskCacheDirectory(
  directory: CacheDiskDirectory,
  policy: PruningPolicy,
  isCacheFile: (entry: unknown) => entry is CacheDiskFile,
): void {
  try {
    const summary = directory.info();
    if (
      summary.exists &&
      typeof summary.size === "number" &&
      Number.isFinite(summary.size) &&
      summary.size >= 0 &&
      summary.size <= policy.maximumBytes &&
      Array.isArray(summary.files) &&
      summary.files.length <= policy.maximumEntries
    ) {
      return;
    }
  } catch {
    // 一括取得が使えなくても、既存の個別取得で上限を確認する。
  }
  pruneDiskCacheEntries(directory.list().filter(isCacheFile), policy);
}

/** サイズを一度だけ読み、超過時にだけ時刻取得・整列・削除を行う。削除失敗は次回へ持ち越す。 */
export function pruneDiskCacheEntries(files: readonly CacheDiskFile[], policy: PruningPolicy) {
  const entries = files.map((file) => ({ file, bytes: file.size }));
  let remainingBytes = entries.reduce((sum, entry) => sum + entry.bytes, 0);
  let remainingEntries = entries.length;
  let removedEntries = 0;
  const overLimit = () => remainingBytes > policy.maximumBytes || remainingEntries > policy.maximumEntries;
  if (!overLimit()) return { remainingBytes, remainingEntries, removedEntries };
  const ordered = entries
    .map((entry) => ({ ...entry, modifiedAt: entry.file.modificationTime ?? 0 }))
    .sort((left, right) => left.modifiedAt - right.modifiedAt);
  for (const { file, bytes } of ordered) {
    if (!overLimit()) break;
    if (file.uri === policy.protectedUri) continue;
    try {
      file.delete();
      remainingBytes = Math.max(0, remainingBytes - bytes);
      remainingEntries -= 1;
      removedEntries += 1;
    } catch {
      // 表示中の媒体を維持し、削除できなかった分は次回の整理で再確認する。
    }
  }
  return { remainingBytes, remainingEntries, removedEntries };
}
