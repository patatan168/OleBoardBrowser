/** Webの投稿Cookieなどを、投稿データと共通の暗号化領域で管理する。 */
export {
  deletePrivatePostValue as deleteSensitiveValue,
  loadPrivatePostValue as loadSensitiveValue,
  savePrivatePostValue as saveSensitiveValue,
} from "../post/privatePostStorage";

/** Webでは必要になった時点で読み込み、先読み用の値は保持しない。 */
export function preloadSensitiveValue(_key: string) {
  return () => undefined;
}
