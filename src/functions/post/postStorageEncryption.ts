/** WebではIndexedDBに保存したエクスポート不可の鍵で投稿データを暗号化する。 */
import { Buffer } from "buffer";
import { createPostStorageKeyReader } from "./postStorageKeyReader";

const DATABASE = "ole-board-browser-post-keys";
const KEY_STORE = "keys";
const KEY_ID = "post-storage-aes-key-v1";
const NONCE_BYTES = 12;
const getKey = createPostStorageKeyReader(readKey);

/** ブラウザー内の鍵保存領域を開く。 */
function openKeyDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(KEY_STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** 同時に複数タブが起動しても、最初に確定した鍵を共有する。 */
function readOrInsertKey(database: IDBDatabase, candidate?: CryptoKey): Promise<CryptoKey> {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(KEY_STORE, candidate ? "readwrite" : "readonly");
    const store = transaction.objectStore(KEY_STORE);
    const request = store.get(KEY_ID);
    let key: CryptoKey | undefined;
    request.onsuccess = () => {
      key = request.result ?? candidate;
      if (request.result === undefined && candidate) store.add(candidate, KEY_ID);
    };
    transaction.oncomplete = () => {
      if (key) resolve(key);
      else reject(new Error("投稿データの暗号鍵を読み込めませんでした。"));
    };
    transaction.onabort = () => reject(transaction.error);
  });
}

/** 永続化が確定した鍵だけを返し、復号時に鍵がない場合はエラーにする。 */
async function readKey(create: boolean) {
  if (!globalThis.crypto?.subtle || !globalThis.indexedDB) {
    throw new Error("投稿データの暗号化には安全な接続と端末内ストレージが必要です。");
  }
  const database = await openKeyDatabase();
  try {
    const candidate = create
      ? await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"])
      : undefined;
    return await readOrInsertKey(database, candidate);
  } finally {
    database.close();
  }
}

/** レコード名を認証対象に含め、毎回異なるノンスで投稿データを暗号化する。 */
export async function encryptPostValue(key: string, value: string) {
  const encryptionKey = await getKey(true);
  const iv = crypto.getRandomValues(new Uint8Array(NONCE_BYTES));
  const encoder = new TextEncoder();
  const sealed = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encoder.encode(key) },
    encryptionKey,
    encoder.encode(value),
  );
  return Buffer.concat([iv, new Uint8Array(sealed)]).toString("base64");
}

/** レコード名と認証タグを検証して投稿データを復元する。 */
export async function decryptPostValue(key: string, value: string) {
  const encryptionKey = await getKey(false);
  const bytes = Uint8Array.from(Buffer.from(value, "base64"));
  const plaintext = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: bytes.subarray(0, NONCE_BYTES), additionalData: new TextEncoder().encode(key) },
    encryptionKey,
    bytes.subarray(NONCE_BYTES),
  );
  return new TextDecoder("utf-8", { ignoreBOM: true }).decode(plaintext);
}
