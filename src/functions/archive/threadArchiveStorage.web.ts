/** アーカイブのDAT本文をIndexedDBに保存する。 */
import { createThreadArchiveRepository } from "./threadArchiveRepository";

const ARCHIVE_DATABASE_NAME = "ole-board-browser-thread-archives";
const ARCHIVE_STORE_NAME = "dat";

/** Webの大容量DAT本文用IndexedDBを開き、初回だけストアを作成する。 */
function openArchiveDatabase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(ARCHIVE_DATABASE_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(ARCHIVE_STORE_NAME)) {
        request.result.createObjectStore(ARCHIVE_STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("アーカイブ保存領域を開けませんでした"));
  });
}

/** DAT操作を実行し、リクエストを含むトランザクションの確定を待ってから結果を返す。 */
async function runArchiveRequest<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>) {
  const database = await openArchiveDatabase();
  try {
    const transaction = database.transaction(ARCHIVE_STORE_NAME, mode);
    const request = run(transaction.objectStore(ARCHIVE_STORE_NAME));
    return await new Promise<T>((resolve, reject) => {
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error ?? new Error("アーカイブ保存領域を操作できませんでした"));
    });
  } finally {
    database.close();
  }
}

export const { loadArchiveEntries, saveArchiveContent, loadArchiveContent, renameArchiveEntry, deleteArchiveEntry } =
  createThreadArchiveRepository({
    async write(id, datText) {
      await runArchiveRequest("readwrite", (store) => store.put(datText, id));
    },
    read: (id) => runArchiveRequest<string | undefined>("readonly", (store) => store.get(id)),
    async remove(id) {
      await runArchiveRequest("readwrite", (store) => store.delete(id));
    },
    missingMessage: "アーカイブのDATデータが見つかりません",
  });
