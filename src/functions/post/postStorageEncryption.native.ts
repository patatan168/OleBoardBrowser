/** 投稿データを暗号化し、端末専用の鍵をSecureStoreで管理する。 */
import { Buffer } from "buffer";
import { AESEncryptionKey, AESKeySize, AESSealedData, aesDecryptAsync, aesEncryptAsync } from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { createPostStorageKeyReader } from "./postStorageKeyReader";

const KEY = "post-storage-aes-key-v1";
const getKey = createPostStorageKeyReader(readKey);

/** 既存の鍵を読み、書き込みで初めて必要になったときだけ生成する。 */
async function readKey(create: boolean) {
  const stored = await SecureStore.getItemAsync(KEY);
  if (stored !== null) return AESEncryptionKey.import(stored, "hex");
  if (!create) throw new Error("投稿データの暗号鍵を読み込めませんでした。");
  const key = await AESEncryptionKey.generate(AESKeySize.AES256);
  await SecureStore.setItemAsync(KEY, await key.encoded("hex"), {
    keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
  });
  return key;
}

/** 保存キーを認証対象に含めて投稿データを暗号化する。 */
export async function encryptPostValue(key: string, value: string) {
  const sealed = await aesEncryptAsync(Buffer.from(value, "utf8").toString("base64"), await getKey(true), {
    additionalData: Buffer.from(key, "utf8").toString("base64"),
  });
  return sealed.combined("base64");
}

/** 保存キーと認証タグを検証し、暗号化された投稿データを復元する。 */
export async function decryptPostValue(key: string, value: string) {
  // Android SDK57のfromCombinedは、公開型にあるBase64文字列を受け取れない。
  const sealed = AESSealedData.fromCombined(Uint8Array.from(Buffer.from(value, "base64")));
  const plaintext = await aesDecryptAsync(sealed, await getKey(false), {
    output: "base64",
    additionalData: Buffer.from(key, "utf8").toString("base64"),
  });
  return Buffer.from(plaintext, "base64").toString("utf8");
}
