/** ネイティブでは大きい投稿設定や検索設定をファイルに置き、AsyncStorageの行サイズを抑える。 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { randomUUID } from "expo-crypto";
import { Directory, File, Paths } from "expo-file-system";

const FILE_PREFIX = "file:";
const ciphertextStorage = {
  directory: new Directory(Paths.document, "private-post-data"),
  extension: ".enc",
  inlineLimit: 1024 * 1024,
};
const jsonStorage = {
  directory: new Directory(Paths.document, "post-search-settings"),
  extension: ".json",
  inlineLimit: 256 * 1024,
};

/** 保存値が暗号化ファイルを参照しているかを示す。 */
export function isPostCiphertextReference(value: string) {
  return value.startsWith(FILE_PREFIX);
}

/** データ種別に対応したファイル参照だけを許可する。 */
function resolveStoredFile(value: string | null, { directory, extension }: typeof ciphertextStorage) {
  if (value === null || !isPostCiphertextReference(value)) return undefined;
  const fileName = value.slice(FILE_PREFIX.length);
  if (!fileName.endsWith(extension) || !/^[0-9a-f-]{36}$/u.test(fileName.slice(0, -extension.length))) {
    throw new Error("保存データの参照先が正しくありません。");
  }
  return new File(directory, fileName);
}

/** 保存確定後に不要になったファイルを削除する。 */
function discardStoredFile(file: File | undefined) {
  try {
    if (file?.exists) file.delete();
  } catch {
    // 保存済みの世代は有効なため、旧ファイルの掃除失敗でその保存結果を変えない。
  }
}

/** ファイル参照を復元し、小さい値や旧平文はそのまま返す。 */
export async function readPostCiphertext(value: string) {
  const file = resolveStoredFile(value, ciphertextStorage);
  return file ? file.text() : value;
}

/** 新しい値の保存完了後にだけ参照を確定し、旧世代を削除する。 */
async function writeStoredValue(key: string, value: string, storage: typeof ciphertextStorage) {
  const previous = resolveStoredFile(await AsyncStorage.getItem(key), storage);
  if (value.length <= storage.inlineLimit) {
    await AsyncStorage.setItem(key, value);
    discardStoredFile(previous);
    return;
  }

  storage.directory.create({ idempotent: true, intermediates: true });
  const file = new File(storage.directory, randomUUID() + storage.extension);
  try {
    file.create();
    file.write(value);
    await AsyncStorage.setItem(key, FILE_PREFIX + file.name);
  } catch (error) {
    discardStoredFile(file);
    throw error;
  }
  discardStoredFile(previous);
}

/** 投稿データの暗号文を保存する。 */
export function writePostCiphertext(key: string, value: string) {
  return writeStoredValue(key, value, ciphertextStorage);
}

/** 参照を取り除いてから対応する暗号文ファイルを削除する。 */
export async function removePostCiphertext(key: string) {
  const previous = resolveStoredFile(await AsyncStorage.getItem(key), ciphertextStorage);
  await AsyncStorage.removeItem(key);
  discardStoredFile(previous);
}

/** お気に入り検索のJSONを読み込む。未保存時はnull。 */
export async function loadFavoriteSearchJson(key: string) {
  const stored = await AsyncStorage.getItem(key);
  const file = resolveStoredFile(stored, jsonStorage);
  return file ? file.text() : stored;
}

/** お気に入り検索をJSONのまま保存する。大きい値はファイルへ置く。 */
export function saveFavoriteSearchJson(key: string, value: string) {
  return writeStoredValue(key, value, jsonStorage);
}
