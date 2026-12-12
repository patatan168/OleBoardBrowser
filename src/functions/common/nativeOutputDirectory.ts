/** ネイティブで選択したフォルダへの書き込みを作業単位で順序付ける。 */
import { Directory } from "expo-file-system";
import { createSerialTaskQueue } from "./serialTaskQueue.ts";

const writerQueues = new Map<string, ReturnType<typeof createSerialTaskQueue>>();

/** OSの保存先選択を開く。通常のキャンセルはnull、その他の失敗は例外として返す。 */
export async function pickOutputDirectory(initialUri?: string): Promise<Directory | null> {
  try {
    return await Directory.pickDirectoryAsync(initialUri);
  } catch (reason) {
    const message = reason instanceof Error ? reason.message : String(reason);
    if (/cancel(?:led|ed)|キャンセル/i.test(message)) return null;
    throw reason;
  }
}

/** 選択先に存在する同名ファイルの後ろに連番を付ける。 */
export function getAvailableOutputName(existingNames: ReadonlySet<string>, requestedName: string): string {
  const extensionIndex = requestedName.lastIndexOf(".");
  const stem = extensionIndex > 0 ? requestedName.slice(0, extensionIndex) : requestedName;
  const extension = extensionIndex > 0 ? requestedName.slice(extensionIndex) : "";
  let fileName = requestedName;
  for (let suffix = 2; existingNames.has(fileName); suffix += 1) {
    fileName = `${stem} (${suffix})${extension}`;
  }
  return fileName;
}

/** 同じ保存先への書込みを順序付け、名前の照合から出力完了までを同じ操作に収める。 */
export function writeToOutputDirectory<T>(directory: Directory, write: (names: Set<string>) => Promise<T>): Promise<T> {
  const key = directory.uri;
  const enqueue = writerQueues.get(key) ?? createSerialTaskQueue();
  writerQueues.set(key, enqueue);
  const operation = enqueue(() => write(new Set(directory.list().map(({ name }) => name))));
  const pending = enqueue.waitForPending();
  void pending.then(() => {
    if (enqueue.waitForPending() === pending) writerQueues.delete(key);
  });
  return operation;
}
