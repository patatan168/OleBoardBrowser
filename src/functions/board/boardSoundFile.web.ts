import type { BoardSoundInput } from "./boardSoundFile";
import { isBoardSoundId, MAX_BOARD_SOUND_BYTES } from "./boardUpdateSoundPolicy";

/** ブラウザーの永続音源ストアを開く。 */
function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("ole-board-sounds-v1", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("sounds");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error("音源の保存領域を開けませんでした"));
  });
}

/** トランザクションの確定まで待ち、読み書き途中の成功を返さない。 */
async function accessSound(id: string, mode: IDBTransactionMode, blob?: Blob | null): Promise<Blob | undefined> {
  const database = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction("sounds", mode);
      const store = transaction.objectStore("sounds");
      const request = mode === "readonly" ? store.get(id) : blob ? store.put(blob, id) : store.delete(id);
      transaction.oncomplete = () => resolve(mode === "readonly" ? request.result : undefined);
      transaction.onerror = transaction.onabort = () => reject(new Error("音源を保存・読込できませんでした"));
    });
  } finally {
    database.close();
  }
}

/** 選択した音源Blobを保存し、再起動後にも使えるIDを返す。 */
export async function importBoardSound(input: BoardSoundInput): Promise<string> {
  if (!input.file) throw new Error("選択した音源を読み取れませんでした");
  if (!input.file.size || input.file.size > MAX_BOARD_SOUND_BYTES)
    throw new Error("音源は空でない50MB以下のファイルを選択してください");
  const id = `sound-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}.audio`;
  await accessSound(id, "readwrite", input.file);
  return id;
}

/** 保存Blobから、今回の再生中だけ有効なURIを作成する。 */
export async function resolveBoardSoundUri(id: string): Promise<string | null> {
  if (!isBoardSoundId(id)) return null;
  const blob = await accessSound(id, "readonly");
  return blob ? URL.createObjectURL(blob) : null;
}

/** アプリに取り込んだ音源だけを削除する。 */
export async function deleteBoardSound(id: string): Promise<void> {
  if (isBoardSoundId(id)) await accessSound(id, "readwrite", null);
}

/** 再生終了・中断時にobject URLを解放する。 */
export function releaseBoardSoundUri(uri: string | null): void {
  if (uri?.startsWith("blob:")) URL.revokeObjectURL(uri);
}
