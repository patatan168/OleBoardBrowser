/** Webでは投稿データとお気に入り検索を端末内ストレージに保存する。 */
import AsyncStorage from "@react-native-async-storage/async-storage";

/** Webではすべての暗号文をインラインで保存する。 */
export function isPostCiphertextReference(_value: string) {
  return false;
}

/** 暗号文をそのまま返す。 */
export async function readPostCiphertext(value: string) {
  return value;
}

/** 暗号化済みの値で保存領域を置き換える。 */
export async function writePostCiphertext(key: string, value: string) {
  await AsyncStorage.setItem(key, value);
}

/** 暗号化済みの値を削除する。 */
export async function removePostCiphertext(key: string) {
  await AsyncStorage.removeItem(key);
}

/** お気に入り検索のJSONを読み込む。未保存時はnull。 */
export function loadFavoriteSearchJson(key: string) {
  return AsyncStorage.getItem(key);
}

/** お気に入り検索をJSONのまま保存する。 */
export function saveFavoriteSearchJson(key: string, value: string) {
  return AsyncStorage.setItem(key, value);
}
