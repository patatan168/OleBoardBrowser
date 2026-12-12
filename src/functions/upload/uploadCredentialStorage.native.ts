import * as SecureStore from "expo-secure-store";

const CREDENTIALS_KEY = "upload-service-credentials-v1";

/** Android・iOSの暗号化領域からアップロード認証情報を読み込む。 */
export async function loadUploadCredentialsValue() {
  return (await SecureStore.getItemAsync(CREDENTIALS_KEY)) ?? "";
}

/** Android・iOSの暗号化領域へアップロード認証情報を保存する。 */
export async function saveUploadCredentialsValue(value: string) {
  if (value) {
    await SecureStore.setItemAsync(CREDENTIALS_KEY, value, {
      keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
    });
  } else {
    await SecureStore.deleteItemAsync(CREDENTIALS_KEY);
  }
}
