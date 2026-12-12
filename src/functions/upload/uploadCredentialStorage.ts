/** Webのアップロード認証情報にはCookieと同じ暗号化方式を使う。 */
import { deleteSensitiveValue, loadSensitiveValue, saveSensitiveValue } from "../common/sensitiveStorage";

const CREDENTIALS_KEY = "upload-service-credentials-v1";

/** Webの端末内保存領域からアップロード認証情報を読み込む。 */
export async function loadUploadCredentialsValue() {
  return (await loadSensitiveValue(CREDENTIALS_KEY)) ?? "";
}

/** Webの端末内保存領域へアップロード認証情報を保存する。 */
export async function saveUploadCredentialsValue(value: string) {
  if (value) await saveSensitiveValue(CREDENTIALS_KEY, value);
  else await deleteSensitiveValue(CREDENTIALS_KEY);
}
