/** メール欄を含む投稿データを暗号化し、旧平文を同じキーで置き換える。 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { createSerialTaskQueue } from "@/functions/common/serialTaskQueue";
import { decryptPostValue, encryptPostValue } from "./postStorageEncryption";
import {
  isPostCiphertextReference,
  readPostCiphertext,
  removePostCiphertext,
  writePostCiphertext,
} from "./postValueStorage";

export const POST_IDENTITIES_KEY = "board-post-identities-v1";
export const KAKIKOMI_LOG_KEY = "kakikomi-log-v1";
export const OWN_POST_CANDIDATES_PREFIX = "own-post-candidates-v1:";

const ENCRYPTED_PREFIX = "aes-gcm-v1:";
const enqueue = createSerialTaskQueue();

/** 暗号化が成功した値だけを端末へ書き込む。 */
async function writePostValue(key: string, value: string, legacyValue?: string) {
  const ciphertext = await encryptPostValue(key, value);
  // 暗号化を待つ間に別タブが保存した場合は、その値を旧平文で上書きしない。
  if (legacyValue !== undefined && (await AsyncStorage.getItem(key)) !== legacyValue) return false;
  await writePostCiphertext(key, ENCRYPTED_PREFIX + ciphertext);
  return true;
}

/** 暗号文を復元し、旧平文と保存済み暗号文を区別する。 */
async function readPostValue(key: string): Promise<string | null> {
  const stored = await AsyncStorage.getItem(key);
  if (stored === null) return null;
  if (stored.startsWith(ENCRYPTED_PREFIX) || isPostCiphertextReference(stored)) {
    const value = await readPostCiphertext(stored);
    if (!value.startsWith(ENCRYPTED_PREFIX)) throw new Error("投稿データの暗号文を読み込めませんでした。");
    return decryptPostValue(key, value.slice(ENCRYPTED_PREFIX.length));
  }
  return (await writePostValue(key, stored, stored)) ? stored : readPostValue(key);
}

/** 旧値は暗号化保存を完了してから返し、失敗した場合は次回に再試行できる。 */
export function loadPrivatePostValue(key: string) {
  return enqueue(() => readPostValue(key));
}

/** 暗号化保存を移行・読み込み・削除と順序付ける。 */
export function savePrivatePostValue(key: string, value: string) {
  return enqueue(async () => {
    await writePostValue(key, value);
  });
}

/** 保存済みの投稿照合候補を削除する。 */
export function deletePrivatePostValue(key: string) {
  return enqueue(() => removePostCiphertext(key));
}

/** 起動時に、まだ開いていない板設定や履歴に残る旧平文も暗号化する。 */
export async function migratePrivatePostValues() {
  const keys = await AsyncStorage.getAllKeys();
  for (const key of keys) {
    if (key !== POST_IDENTITIES_KEY && key !== KAKIKOMI_LOG_KEY && !key.startsWith(OWN_POST_CANDIDATES_PREFIX)) {
      continue;
    }
    await enqueue(async () => {
      const stored = await AsyncStorage.getItem(key);
      if (stored === null || stored.startsWith(ENCRYPTED_PREFIX) || isPostCiphertextReference(stored)) return;
      await writePostValue(key, stored, stored);
    }).catch(() => undefined);
  }
}
