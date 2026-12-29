import { Directory, File, Paths } from "expo-file-system";
import type { ThreadFileCacheWriteResult } from "@/functions/thread/threadFileCache";
import { getThreadFileCachePrefix, isThreadFileCacheName } from "@/functions/thread/threadFileCachePolicy";

const THREAD_FILE_CACHE_DIRECTORY = "thread-cache-v1";
const threadFileCacheDirectory = new Directory(Paths.document, THREAD_FILE_CACHE_DIRECTORY);
let generationSequence = 0;

/** Android・iOSではすべてのスレッド本文を永続ファイルへ保存する。 */
export const THREAD_FILE_CACHE_SUPPORTED: boolean = true;

/** キャッシュ専用ディレクトリを必要な場合だけ作成する。 */
function ensureThreadFileCacheDirectory() {
  threadFileCacheDirectory.create({ idempotent: true, intermediates: true });
}

/** 同一ミリ秒の連続保存でも重複しない世代名を作成する。 */
function createGenerationName(threadUrl: string) {
  generationSequence = (generationSequence + 1) % Number.MAX_SAFE_INTEGER;
  return `${getThreadFileCachePrefix(threadUrl)}${Date.now().toString(36)}-${generationSequence.toString(36)}`;
}

/** 検証済みファイル名に対応するキャッシュファイルを返す。 */
function getThreadFileCacheFile(fileName: string) {
  return new File(threadFileCacheDirectory, fileName);
}

/**
 * 永続ファイルを読み、参照に記録した文字数と一致する場合だけ返す。
 * @param fileName キャッシュ内の検証対象ファイル名。
 * @param expectedLength 保存時に記録した文字数。
 * @param immediate 初回表示の待機短縮用。通常の更新・背景処理は非同期読込を使う。
 * @returns 長さが一致した本文。欠落・破損・読込失敗時はnull。
 */
export async function readThreadFileCacheText(
  fileName: string,
  expectedLength: number,
  immediate = false,
): Promise<string | null> {
  if (!isThreadFileCacheName(fileName) || !Number.isSafeInteger(expectedLength) || expectedLength < 0) return null;
  const file = getThreadFileCacheFile(fileName);
  if (!file.exists) return null;
  try {
    const value = new TextDecoder("utf-8", { ignoreBOM: true }).decode(
      immediate ? file.bytesSync() : await file.bytes(),
    );
    return value.length === expectedLength ? value : null;
  } catch {
    return null;
  }
}

/** DATと解析済みレスを新しい世代へ書き、索引用のファイル名を返す。 */
export async function writeThreadFileCache(
  threadUrl: string,
  datText: string,
  parsedCacheValue?: string,
): Promise<ThreadFileCacheWriteResult> {
  ensureThreadFileCacheDirectory();
  const generationName = createGenerationName(threadUrl);
  const datFile = getThreadFileCacheFile(`${generationName}.dat`);
  const parsedFile = parsedCacheValue === undefined ? null : getThreadFileCacheFile(`${generationName}.json`);
  try {
    datFile.create({ overwrite: false });
    datFile.write(datText);
    if (parsedFile && parsedCacheValue !== undefined) {
      parsedFile.create({ overwrite: false });
      parsedFile.write(parsedCacheValue);
    }
    return { datFileName: datFile.name, parsedFileName: parsedFile?.name };
  } catch (reason) {
    try {
      if (datFile.exists) datFile.delete();
      if (parsedFile?.exists) parsedFile.delete();
    } catch {
      // 次回の同一URL保存または履歴削除で孤立ファイルを回収する。
    }
    throw reason;
  }
}

/** 指定URLの旧世代ファイルを削除し、指定された現行世代だけ残す。 */
export async function removeThreadFileCache(threadUrl: string, keptFileNames: readonly string[] = []): Promise<void> {
  if (!threadFileCacheDirectory.exists) return;
  const prefix = getThreadFileCachePrefix(threadUrl);
  const kept = new Set(keptFileNames);
  for (const entry of threadFileCacheDirectory.list()) {
    if (!(entry instanceof File) || !entry.name.startsWith(prefix) || kept.has(entry.name)) continue;
    try {
      entry.delete();
    } catch {
      // OS側で同時に消されたファイルは削除済みとして扱う。
    }
  }
}

/** スレッド用の永続ファイルキャッシュをすべて削除する。 */
export async function clearThreadFileCache(): Promise<void> {
  if (threadFileCacheDirectory.exists) threadFileCacheDirectory.delete();
}
