import {
  MAX_THEME_BACKGROUND_IMAGE_BYTES,
  type StoredThemeBackgroundImage,
  type ThemeBackgroundImageInput,
} from "./themeBackgroundImageTypes";

const DATABASE_NAME = "ole-board-browser-theme-backgrounds";
const STORE_NAME = "images";

/** 背景画像用IndexedDBを開き、初回だけBlobストアを作成する。 */
function openDatabase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) request.result.createObjectStore(STORE_NAME);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("背景画像の保存領域を開けませんでした"));
  });
}

/** IndexedDBの完了通知をPromiseへ変換する。 */
function waitForRequest<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("背景画像の保存領域を操作できませんでした"));
  });
}

/** IndexedDBトランザクションがcommitまたはabortするまで待つ。 */
function waitForTransaction(transaction: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error("背景画像の保存領域を操作できませんでした"));
    transaction.onabort = () => reject(transaction.error ?? new Error("背景画像の保存領域を操作できませんでした"));
  });
}

/** 選択結果から永続保存できる画像Blobを取得する。 */
async function resolveImageBlob(input: ThemeBackgroundImageInput) {
  if (input.webFile) return input.webFile;
  const response = await fetch(input.uri);
  if (!response.ok) throw new Error("選択した背景画像を読み取れませんでした");
  return response.blob();
}

/** Webで選択した画像をIndexedDBへ保存し、表示用object URLを返す。 */
export async function saveThemeBackgroundImage(input: ThemeBackgroundImageInput): Promise<StoredThemeBackgroundImage> {
  const blob = await resolveImageBlob(input);
  if (blob.size > MAX_THEME_BACKGROUND_IMAGE_BYTES) {
    throw new Error("背景画像は25MB以下を選択してください");
  }
  const id = `background-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  const database = await openDatabase();
  try {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    await Promise.all([
      waitForRequest(transaction.objectStore(STORE_NAME).put(blob, id)),
      waitForTransaction(transaction),
    ]);
  } finally {
    database.close();
  }
  try {
    return { id, uri: URL.createObjectURL(blob) };
  } catch (reason) {
    await deleteThemeBackgroundImage(id).catch(() => undefined);
    throw reason;
  }
}

/** IndexedDBの保存済みBlobから表示用object URLを復元する。 */
export async function loadThemeBackgroundImageUri(id: string): Promise<string | null> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(STORE_NAME, "readonly");
    const [blob] = await Promise.all([
      waitForRequest<Blob | undefined>(transaction.objectStore(STORE_NAME).get(id)),
      waitForTransaction(transaction),
    ]);
    return blob ? URL.createObjectURL(blob) : null;
  } finally {
    database.close();
  }
}

/** 指定された保存済み背景画像Blobだけを削除する。 */
export async function deleteThemeBackgroundImage(id: string): Promise<void> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(STORE_NAME, "readwrite");
    await Promise.all([
      waitForRequest(transaction.objectStore(STORE_NAME).delete(id)),
      waitForTransaction(transaction),
    ]);
  } finally {
    database.close();
  }
}

/** Web表示用に生成したobject URLを解放する。 */
export function releaseThemeBackgroundImageUri(uri: string | null): void {
  if (uri?.startsWith("blob:")) URL.revokeObjectURL(uri);
}
