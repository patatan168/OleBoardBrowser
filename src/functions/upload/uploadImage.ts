/** 画像・動画を対応サービスへ送り、設定した順で自動切替する。 */

import { File as ExpoFile } from "expo-file-system";
import { Platform } from "react-native";
import { readResponseText } from "@/functions/common/readResponseBytes";
import {
  getDirectUploadEndpoint,
  MAX_UPLOAD_IMAGE_SIZE,
  MAX_UPLOAD_RESPONSE_SIZE,
  MAX_UPLOAD_VIDEO_SIZE,
} from "@/functions/upload/uploadProvider";
import {
  getUploadAttempts,
  getUploadCredential,
  type UploadMediaKind,
  type UploadServiceId,
  type UploadSettings,
  validateUploadSettings,
} from "@/functions/upload/uploadSettings";

export type UploadImageInput = {
  uri: string;
  file?: Blob | null;
  fileName: string;
  mimeType: string;
  fileSize?: number | null;
};

export type UploadImageResult = {
  id: string;
  url: string;
  serviceId: UploadServiceId;
  fileName: string;
  uploadedAt: number;
  mediaKind: UploadMediaKind;
  failedServices: UploadServiceId[];
  remoteDeleteKey?: string;
};

type ParsedUploadResponse = { url: string; remoteDeleteKey?: string };

const MIN_UPLOAD_TIMEOUT_MS = 20_000;
const MAX_UPLOAD_TIMEOUT_MS = 180_000;
const UPLOAD_TIMEOUT_BYTES_PER_SECOND = 128 * 1024;

/** 接続待ちは短く抑えつつ、大きいファイルには転送時間を確保する。 */
function getUploadTimeoutMs(fileSize: number | null) {
  if (fileSize === null) return 60_000;
  return Math.min(
    MAX_UPLOAD_TIMEOUT_MS,
    MIN_UPLOAD_TIMEOUT_MS + Math.ceil(fileSize / UPLOAD_TIMEOUT_BYTES_PER_SECOND) * 1_000,
  );
}

/** Expo FileSystemのFileまたはWebのFileをmultipart/form-dataへ追加する。 */
function appendFile(formData: FormData, fieldName: string, input: UploadImageInput) {
  if (Platform.OS !== "web") {
    formData.append(fieldName, new ExpoFile(input.uri));
    return;
  }
  if (!input.file) throw new Error("選択したファイルを読み込めませんでした");
  formData.append(fieldName, input.file, input.fileName);
}

/** サービス固有のフィールド名でアップロードフォームを作成する。 */
function createUploadForm(serviceId: UploadServiceId, input: UploadImageInput, credential: string) {
  const formData = new FormData();
  if (serviceId === "catbox") {
    formData.append("reqtype", "fileupload");
    appendFile(formData, "fileToUpload", input);
  } else if (serviceId === "gyazo") {
    formData.append("access_token", credential);
    formData.append("access_policy", "anyone");
    formData.append("metadata_is_public", "false");
    appendFile(formData, "imagedata", input);
  } else if (serviceId === "imgbb") {
    appendFile(formData, "image", input);
  } else if (serviceId === "litterbox") {
    formData.append("reqtype", "fileupload");
    formData.append("time", "72h");
    appendFile(formData, "fileToUpload", input);
  } else {
    appendFile(formData, "files[]", input);
  }
  return formData;
}

/** 応答URLが選択したサービスの配信ドメインか検証する。 */
function validateResultUrl(serviceId: UploadServiceId, value: unknown) {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value.trim());
    const host = url.hostname.toLowerCase();
    const validHost =
      (serviceId === "catbox" && host === "files.catbox.moe") ||
      (serviceId === "gyazo" && host === "i.gyazo.com") ||
      (serviceId === "imgbb" && host === "i.ibb.co") ||
      (serviceId === "litterbox" && host === "litter.catbox.moe") ||
      (serviceId === "uguu" && (host === "uguu.se" || host.endsWith(".uguu.se")));
    return url.protocol === "https:" && !url.username && !url.password && !url.port && validHost
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

/** アップロードサービスごとの応答から直接参照URLを取り出す。 */
async function parseUploadResponse(serviceId: UploadServiceId, response: Response) {
  const text = await readResponseText(response, undefined, MAX_UPLOAD_RESPONSE_SIZE);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  if (serviceId === "catbox" || serviceId === "litterbox") {
    const url = validateResultUrl(serviceId, text);
    if (!url) throw new Error("アップロード先URLを取得できませんでした");
    return { url } satisfies ParsedUploadResponse;
  }

  if (serviceId === "gyazo") {
    const body = JSON.parse(text) as {
      image_id?: string;
      url?: string;
    } | null;
    const url = validateResultUrl(serviceId, body?.url);
    if (!url) throw new Error("アップロード先URLを取得できませんでした");
    const remoteDeleteKey =
      typeof body?.image_id === "string" && /^[a-zA-Z0-9_-]{6,128}$/.test(body.image_id) ? body.image_id : undefined;
    return { url, remoteDeleteKey } satisfies ParsedUploadResponse;
  }

  if (serviceId === "imgbb") {
    const body = JSON.parse(text) as {
      success?: boolean;
      data?: { url?: string };
    } | null;
    if (body?.success !== true) throw new Error("アップロード先が送信を拒否しました");
    const url = validateResultUrl(serviceId, body.data?.url);
    if (!url) throw new Error("アップロード先URLを取得できませんでした");
    return { url } satisfies ParsedUploadResponse;
  }

  const body = JSON.parse(text) as {
    success?: boolean;
    files?: Array<{ url?: string }>;
  } | null;
  if (body?.success !== true) throw new Error("アップロード先が送信を拒否しました");
  const url = validateResultUrl(serviceId, body.files?.[0]?.url);
  if (!url) throw new Error("アップロード先URLを取得できませんでした");
  return { url } satisfies ParsedUploadResponse;
}

/** 1つのサービスへファイルをアップロードする。 */
async function uploadToService(
  serviceId: UploadServiceId,
  input: UploadImageInput,
  credential: string,
  mediaKind: UploadMediaKind,
  fileSize: number | null,
) {
  const usesWebRelay = Platform.OS === "web" && serviceId === "gyazo";
  const requestUrl = usesWebRelay
    ? `/upload?service=${serviceId}&media=${mediaKind}`
    : getDirectUploadEndpoint(serviceId, credential);
  const formData = usesWebRelay
    ? (() => {
        const data = new FormData();
        appendFile(data, "file", input);
        if (credential) data.append("credential", credential);
        return data;
      })()
    : createUploadForm(serviceId, input, credential);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), getUploadTimeoutMs(fileSize));
  try {
    const response = await fetch(requestUrl, {
      method: "POST",
      body: formData,
      signal: controller.signal,
      credentials: "omit",
      redirect: "error",
    });
    return await parseUploadResponse(serviceId, response);
  } catch {
    if (controller.signal.aborted) throw new Error("アップロード先が応答しませんでした");
    // 例外や応答にAPIキー付きURLや送信内容が含まれる場合があるため、画面には転記しない。
    throw new Error("アップロード先との通信または応答の確認に失敗しました");
  } finally {
    clearTimeout(timeout);
  }
}

/** 選択されたファイルの既知サイズを返し、ネイティブではURIからも補完する。 */
function getInputFileSize(input: UploadImageInput) {
  const actualSize = Platform.OS === "web" ? input.file?.size : input.uri ? new ExpoFile(input.uri).size : null;
  const reportedSize = input.fileSize;
  if (reportedSize == null || !Number.isFinite(reportedSize)) return actualSize ?? null;
  return Math.max(reportedSize, actualSize ?? 0);
}

/** 画像または動画を対応サービスへアップロードする共通処理。 */
async function uploadMedia(
  input: UploadImageInput,
  settings: UploadSettings,
  mediaKind: UploadMediaKind,
  mayStartRequest?: () => boolean,
): Promise<UploadImageResult> {
  const mediaLabel = mediaKind === "video" ? "動画" : "画像";
  if (!input.uri && !input.file) throw new Error(`選択した${mediaLabel}データを読み込めませんでした`);
  const maxSize = mediaKind === "video" ? MAX_UPLOAD_VIDEO_SIZE : MAX_UPLOAD_IMAGE_SIZE;
  const fileSize = getInputFileSize(input);
  if (fileSize !== null && fileSize > maxSize) {
    throw new Error(`${mediaLabel}は${mediaKind === "video" ? 100 : 20}MB以下にしてください`);
  }
  const settingsError = validateUploadSettings(settings, mediaKind);
  if (settingsError) throw new Error(settingsError);

  const failedServices: UploadServiceId[] = [];
  let lastError = "アップロードできませんでした";
  const attempts = getUploadAttempts(settings, mediaKind).filter(
    (serviceId) => Platform.OS !== "web" || serviceId === "gyazo" || serviceId === "imgbb" || serviceId === "litterbox",
  );
  if (attempts.length === 0) {
    throw new Error(`${mediaLabel}をアップロードできませんでした: Web版では選択したサービスを利用できません`);
  }
  for (const serviceId of attempts) {
    if (mayStartRequest && !mayStartRequest()) break;
    try {
      const { url, remoteDeleteKey } = await uploadToService(
        serviceId,
        input,
        getUploadCredential(serviceId, settings),
        mediaKind,
        fileSize,
      );
      const id = new URL(url).pathname.split("/").filter(Boolean).at(-1) ?? url;
      return {
        id,
        url,
        serviceId,
        fileName: input.fileName,
        uploadedAt: Date.now(),
        mediaKind,
        failedServices,
        remoteDeleteKey,
      };
    } catch (reason) {
      failedServices.push(serviceId);
      lastError = reason instanceof Error ? reason.message : lastError;
    }
  }
  throw new Error(`${mediaLabel}をアップロードできませんでした: ${lastError}`);
}

/**
 * 設定されたサービスへ画像をアップロードし、自動選択時は失敗したサービスから順に切り替える。
 * @param mayStartRequest 次の送信を開始できるか。送信済みの応答は最後まで受け取る。
 * @throws 画像が大きすぎる、データ不足、全サービス失敗の場合。
 */
export async function uploadImage(
  input: UploadImageInput,
  settings: UploadSettings,
  mayStartRequest?: () => boolean,
): Promise<UploadImageResult> {
  return uploadMedia(input, settings, "image", mayStartRequest);
}

/**
 * 設定された動画対応サービスへ1件の動画をアップロードする。
 * @param mayStartRequest 次の送信を開始できるか。送信済みの応答は最後まで受け取る。
 * @throws 動画が100MBを超える、データ不足、全サービス失敗の場合。
 */
export async function uploadVideo(
  input: UploadImageInput,
  settings: UploadSettings,
  mayStartRequest?: () => boolean,
): Promise<UploadImageResult> {
  return uploadMedia(input, settings, "video", mayStartRequest);
}
