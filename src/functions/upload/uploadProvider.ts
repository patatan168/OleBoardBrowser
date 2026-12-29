import type { UploadServiceId } from "@/functions/upload/uploadSettings";

/** 直接送信とWeb中継で共通の応答上限。 */
export const MAX_UPLOAD_RESPONSE_SIZE = 256 * 1024;
export const MAX_UPLOAD_IMAGE_SIZE = 20 * 1024 * 1024;
/** 動画1件に許可する最大バイト数。 */
export const MAX_UPLOAD_VIDEO_SIZE = 100 * 1024 * 1024;

const DIRECT_ENDPOINTS: Record<UploadServiceId, string> = {
  catbox: "https://catbox.moe/user/api.php",
  gyazo: "https://upload.gyazo.com/api/upload",
  imgbb: "https://api.imgbb.com/1/upload",
  litterbox: "https://litterbox.catbox.moe/resources/internals/api.php",
  uguu: "https://uguu.se/upload",
};

/** サービス固有のフィールド名でWeb中継用フォームを作成する。 */
export function createServerUploadForm(serviceId: UploadServiceId, file: Blob, fileName: string, credential: string) {
  const formData = new FormData();
  if (serviceId === "catbox") {
    formData.append("reqtype", "fileupload");
    formData.append("fileToUpload", file, fileName);
  } else if (serviceId === "gyazo") {
    formData.append("access_token", credential);
    formData.append("access_policy", "anyone");
    formData.append("metadata_is_public", "false");
    formData.append("imagedata", file, fileName);
  } else if (serviceId === "imgbb") {
    formData.append("image", file, fileName);
  } else if (serviceId === "litterbox") {
    formData.append("reqtype", "fileupload");
    formData.append("time", "72h");
    formData.append("fileToUpload", file, fileName);
  } else {
    formData.append("files[]", file, fileName);
  }
  return formData;
}

/** ネイティブから直接送信する固定URLを返す。 */
export function getDirectUploadEndpoint(serviceId: UploadServiceId, credential = "") {
  const endpoint = DIRECT_ENDPOINTS[serviceId];
  return serviceId === "imgbb" ? `${endpoint}?key=${encodeURIComponent(credential)}` : endpoint;
}
