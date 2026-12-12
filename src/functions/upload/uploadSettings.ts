/** アップロード先と端末専用の認証情報を読み込み、保存完了まで管理する。 */

import AsyncStorage from "@react-native-async-storage/async-storage";
import { loadUploadCredentialsValue, saveUploadCredentialsValue } from "@/functions/upload/uploadCredentialStorage";
import { parseStoredSettingsJson } from "../common/parseStoredSettingsJson.ts";
import { createSerialTaskQueue } from "../common/serialTaskQueue.ts";

const SETTINGS_KEY = "image-upload-settings-v1";
const enqueue = createSerialTaskQueue();

export type UploadServiceId = "catbox" | "gyazo" | "imgbb" | "litterbox" | "uguu";
export type UploadServiceSelection = "auto" | UploadServiceId;
/** アップロード対象のメディア種別。 */
export type UploadMediaKind = "image" | "video";

export type UploadSettings = {
  service: UploadServiceSelection;
  deleteRemoteOnHistoryDelete: boolean;
  gyazoAccessToken: string;
  imgbbApiKey: string;
};

export type UploadServiceDefinition = {
  id: UploadServiceId;
  name: string;
  retention: string;
  description: string;
  websiteUrl: string;
  credentialLabel?: string;
};

export const UPLOAD_SERVICES: UploadServiceDefinition[] = [
  {
    id: "catbox",
    name: "Catbox",
    retention: "長期保存",
    description: "認証不要。画像を長く残したい通常の投稿向けです。",
    websiteUrl: "https://catbox.moe/",
  },
  {
    id: "gyazo",
    name: "Gyazo",
    retention: "長期保存",
    description: "Gyazoアカウントへ保存します。Access Tokenが必要です。",
    websiteUrl: "https://gyazo.com/oauth/applications",
    credentialLabel: "Access Token",
  },
  {
    id: "imgbb",
    name: "ImgBB",
    retention: "長期保存",
    description: "有効期限を付けずに保存します。ImgBB APIキーが必要です。",
    websiteUrl: "https://api.imgbb.com/",
    credentialLabel: "APIキー",
  },
  {
    id: "litterbox",
    name: "Litterbox",
    retention: "72時間",
    description: "認証不要。数日だけ共有したい画像向けです。",
    websiteUrl: "https://litterbox.catbox.moe/",
  },
  {
    id: "uguu",
    name: "Uguu",
    retention: "3時間",
    description: "認証不要。短時間だけ共有する予備サービスです。",
    websiteUrl: "https://uguu.se/",
  },
];

export const DEFAULT_UPLOAD_SETTINGS: UploadSettings = {
  service: "auto",
  deleteRemoteOnHistoryDelete: true,
  gyazoAccessToken: "",
  imgbbApiKey: "",
};

type StoredUploadSettings = Pick<UploadSettings, "service" | "deleteRemoteOnHistoryDelete">;
type UploadCredentials = Pick<UploadSettings, "gyazoAccessToken" | "imgbbApiKey">;

/** 保存値が現在対応しているアップロードサービスか検証する。 */
function normalizeSettings(value: unknown): StoredUploadSettings {
  if (!value || typeof value !== "object") {
    return { service: "auto", deleteRemoteOnHistoryDelete: true };
  }
  const settings = value as Partial<StoredUploadSettings>;
  const service = settings.service;
  const deleteRemoteOnHistoryDelete = settings.deleteRemoteOnHistoryDelete !== false;
  if (
    service === "auto" ||
    service === "catbox" ||
    service === "gyazo" ||
    service === "imgbb" ||
    service === "litterbox" ||
    service === "uguu"
  ) {
    return { service, deleteRemoteOnHistoryDelete };
  }
  return { service: "auto", deleteRemoteOnHistoryDelete };
}

/** 保存された認証情報から既知の文字列項目だけを取り出す。 */
function normalizeCredentials(value: unknown): UploadCredentials {
  if (!value || typeof value !== "object") return { gyazoAccessToken: "", imgbbApiKey: "" };
  const credentials = value as Partial<UploadCredentials>;
  return {
    gyazoAccessToken: typeof credentials.gyazoAccessToken === "string" ? credentials.gyazoAccessToken.trim() : "",
    imgbbApiKey: typeof credentials.imgbbApiKey === "string" ? credentials.imgbbApiKey.trim() : "",
  };
}

/** 空の認証情報は未保存として扱い、破損したJSONは利用者に通知する。 */
function parseCredentials(value: string): UploadCredentials {
  return normalizeCredentials(value ? parseStoredSettingsJson(value, "object", "アップロード認証情報") : undefined);
}

/** 公開設定と認証情報を、先に受け付けた更新が終わってから読み込む。 */
export function loadUploadSettings(): Promise<UploadSettings> {
  return enqueue(async () => {
    const [value, credentials] = await Promise.all([AsyncStorage.getItem(SETTINGS_KEY), loadUploadCredentialsValue()]);
    const parsed = value === null ? undefined : parseStoredSettingsJson(value, "object", "アップロード設定");
    return { ...normalizeSettings(parsed), ...parseCredentials(credentials) };
  });
}

/**
 * 認証情報の変更を先に確定し、公開設定の保存に失敗した場合は元の認証情報へ戻す。
 * @param settings 端末に保存する公開設定と認証情報。
 * @throws 永続化に失敗した場合。復旧にも失敗した場合は両方の原因を保持する。
 */
export function saveUploadSettings(settings: UploadSettings): Promise<UploadSettings> {
  return enqueue(async () => {
    const stored = normalizeSettings(settings);
    const credentials = normalizeCredentials(settings);
    const previousValue = await loadUploadCredentialsValue();
    const previous = parseCredentials(previousValue);
    const credentialsChanged =
      previous.gyazoAccessToken !== credentials.gyazoAccessToken || previous.imgbbApiKey !== credentials.imgbbApiKey;
    if (credentialsChanged) {
      const value = credentials.gyazoAccessToken || credentials.imgbbApiKey ? JSON.stringify(credentials) : "";
      await saveUploadCredentialsValue(value);
    }
    try {
      await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(stored));
    } catch (error) {
      if (credentialsChanged) {
        try {
          await saveUploadCredentialsValue(previousValue);
        } catch (rollbackError) {
          throw new AggregateError(
            [error, rollbackError],
            "アップロード設定の保存と認証情報の復旧に失敗しました。設定を確認してください。",
          );
        }
      }
      throw error;
    }
    return { ...stored, ...credentials };
  });
}

/**
 * 端末の認証情報を参照し、バックアップに含まれる公開設定だけを復元する。
 * @param settings バックアップから復元する項目。
 * @returns 端末の認証情報を合成した保存実値。必要な認証がなければ自動選択へ戻す。
 */
export function restoreUploadSettings(settings: StoredUploadSettings): Promise<UploadSettings> {
  return enqueue(async () => {
    const credentials = parseCredentials(await loadUploadCredentialsValue());
    const restored = normalizeSettings(settings);
    if (
      (restored.service === "gyazo" && !credentials.gyazoAccessToken) ||
      (restored.service === "imgbb" && !credentials.imgbbApiKey)
    ) {
      restored.service = "auto";
    }
    await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(restored));
    return { ...restored, ...credentials };
  });
}

/** サービスIDに対応する表示情報を返す。 */
export function getUploadService(serviceId: UploadServiceId) {
  const service = UPLOAD_SERVICES.find((item) => item.id === serviceId);
  if (!service) throw new Error("未対応のアップロードサービスです");
  return service;
}

/** 指定サービスが画像または動画のアップロードに対応しているか返す。 */
export function supportsUploadMedia(serviceId: UploadServiceId, mediaKind: UploadMediaKind) {
  return mediaKind === "image" || serviceId === "catbox" || serviceId === "litterbox" || serviceId === "uguu";
}

/** 設定された選択方法を、メディア種別に応じて実際に試すサービスの順番へ展開する。 */
export function getUploadAttempts(settings: UploadSettings, mediaKind: UploadMediaKind = "image"): UploadServiceId[] {
  if (settings.service !== "auto") return [settings.service];
  if (mediaKind === "video") return ["catbox", "litterbox", "uguu"];
  const attempts: UploadServiceId[] = ["catbox"];
  if (settings.gyazoAccessToken) attempts.push("gyazo");
  if (settings.imgbbApiKey) attempts.push("imgbb");
  return [...attempts, "litterbox", "uguu"];
}

/** サービスに必要な認証情報を返す。認証不要なら空文字を返す。 */
export function getUploadCredential(serviceId: UploadServiceId, settings: UploadSettings) {
  if (serviceId === "gyazo") return settings.gyazoAccessToken.trim();
  if (serviceId === "imgbb") return settings.imgbbApiKey.trim();
  return "";
}

/** 手動選択したサービスがメディア種別に対応し、必要な認証情報が揃っているか検証する。 */
export function validateUploadSettings(settings: UploadSettings, mediaKind: UploadMediaKind = "image") {
  if (settings.service !== "auto" && !supportsUploadMedia(settings.service, mediaKind)) {
    return `${getUploadService(settings.service).name}は動画アップロードに対応していません`;
  }
  if (settings.service === "gyazo" && !settings.gyazoAccessToken.trim()) return "GyazoのAccess Tokenを入力してください";
  if (settings.service === "imgbb" && !settings.imgbbApiKey.trim()) return "ImgBBのAPIキーを入力してください";
  return null;
}
