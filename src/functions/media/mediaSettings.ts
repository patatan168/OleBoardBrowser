import AsyncStorage from "@react-native-async-storage/async-storage";
import type { MediaImageSizePolicy } from "@/functions/media/mediaImageSizePolicy";

const STORAGE_KEY = "media-display-settings-v1";

export type ThumbnailSize = "small" | "medium" | "large";
export const MIN_IMAGE_DOWNLOAD_SIZE_LIMIT_MB = 1;
export const MAX_IMAGE_DOWNLOAD_SIZE_LIMIT_MB = 50;
export const DEFAULT_IMAGE_DOWNLOAD_SIZE_LIMIT_MB = 10;

export type MediaDisplaySettings = {
  /** 初回の設定読込中は未判定のサムネイルを描画しない。保存対象外。 */
  previewSettingsPending?: boolean;
  thumbnailSize: ThumbnailSize;
  alwaysDeferThumbnails: boolean;
  deferThumbnailsOnCellular: boolean;
  imageDownloadSizeLimitEnabled: boolean;
  imageDownloadSizeLimitMb: number;
  allowUnknownImageSize: boolean;
  saveMediaImmediately: boolean;
  saveDirectoryUri: string | null;
  saveDirectoryName: string | null;
  hideGore: boolean;
  hideAdult: boolean;
  hideUnclassified: boolean;
  mosaicEnabled: boolean;
  negativeThreshold: number;
};

export const DEFAULT_MEDIA_DISPLAY_SETTINGS: MediaDisplaySettings = {
  thumbnailSize: "medium",
  alwaysDeferThumbnails: false,
  deferThumbnailsOnCellular: true,
  imageDownloadSizeLimitEnabled: false,
  imageDownloadSizeLimitMb: DEFAULT_IMAGE_DOWNLOAD_SIZE_LIMIT_MB,
  allowUnknownImageSize: true,
  saveMediaImmediately: true,
  saveDirectoryUri: null,
  saveDirectoryName: null,
  hideGore: false,
  hideAdult: false,
  hideUnclassified: true,
  mosaicEnabled: true,
  negativeThreshold: 1,
};

const THUMBNAIL_WIDTHS: Record<ThumbnailSize, number> = {
  small: 120,
  medium: 200,
  large: 320,
};

/** 保存値を対応範囲内のメディア表示設定へ正規化する。 */
export function normalizeMediaDisplaySettings(value: unknown): MediaDisplaySettings {
  if (!value || typeof value !== "object") return DEFAULT_MEDIA_DISPLAY_SETTINGS;
  const settings = value as Partial<MediaDisplaySettings>;
  const thumbnailSize = ["small", "medium", "large"].includes(settings.thumbnailSize ?? "")
    ? (settings.thumbnailSize as ThumbnailSize)
    : DEFAULT_MEDIA_DISPLAY_SETTINGS.thumbnailSize;
  const threshold = Number.isFinite(settings.negativeThreshold)
    ? Math.round(settings.negativeThreshold ?? DEFAULT_MEDIA_DISPLAY_SETTINGS.negativeThreshold)
    : DEFAULT_MEDIA_DISPLAY_SETTINGS.negativeThreshold;
  const rawImageDownloadSizeLimitMb = Number.isFinite(settings.imageDownloadSizeLimitMb)
    ? Math.round(settings.imageDownloadSizeLimitMb ?? DEFAULT_IMAGE_DOWNLOAD_SIZE_LIMIT_MB)
    : DEFAULT_IMAGE_DOWNLOAD_SIZE_LIMIT_MB;
  return {
    thumbnailSize,
    alwaysDeferThumbnails: settings.alwaysDeferThumbnails === true,
    deferThumbnailsOnCellular:
      typeof settings.deferThumbnailsOnCellular === "boolean"
        ? settings.deferThumbnailsOnCellular
        : DEFAULT_MEDIA_DISPLAY_SETTINGS.deferThumbnailsOnCellular,
    imageDownloadSizeLimitEnabled: settings.imageDownloadSizeLimitEnabled === true,
    imageDownloadSizeLimitMb: Math.min(
      MAX_IMAGE_DOWNLOAD_SIZE_LIMIT_MB,
      Math.max(MIN_IMAGE_DOWNLOAD_SIZE_LIMIT_MB, rawImageDownloadSizeLimitMb),
    ),
    allowUnknownImageSize:
      typeof settings.allowUnknownImageSize === "boolean"
        ? settings.allowUnknownImageSize
        : DEFAULT_MEDIA_DISPLAY_SETTINGS.allowUnknownImageSize,
    saveMediaImmediately:
      typeof settings.saveMediaImmediately === "boolean"
        ? settings.saveMediaImmediately
        : DEFAULT_MEDIA_DISPLAY_SETTINGS.saveMediaImmediately,
    saveDirectoryUri: typeof settings.saveDirectoryUri === "string" ? settings.saveDirectoryUri : null,
    saveDirectoryName: typeof settings.saveDirectoryName === "string" ? settings.saveDirectoryName : null,
    hideGore: settings.hideGore === true,
    hideAdult: settings.hideAdult === true,
    hideUnclassified: settings.hideUnclassified !== false,
    mosaicEnabled:
      typeof settings.mosaicEnabled === "boolean"
        ? settings.mosaicEnabled
        : DEFAULT_MEDIA_DISPLAY_SETTINGS.mosaicEnabled,
    negativeThreshold: Math.min(20, Math.max(1, threshold)),
  };
}

/** 画像取得設定をバイト単位の判定方針へ変換する。 */
export function getMediaImageSizePolicy(settings: MediaDisplaySettings): MediaImageSizePolicy {
  return {
    maximumBytes: settings.imageDownloadSizeLimitEnabled ? settings.imageDownloadSizeLimitMb * 1024 * 1024 : null,
    allowUnknownSize: settings.allowUnknownImageSize,
  };
}

/**
 * 端末に保存されたサムネイル、回線別取得、モザイクの設定を読み込む。
 * @returns 検証済みの表示設定。未保存または破損時は既定値。
 */
export async function loadMediaDisplaySettings(): Promise<MediaDisplaySettings> {
  const value = await AsyncStorage.getItem(STORAGE_KEY);
  if (!value) return DEFAULT_MEDIA_DISPLAY_SETTINGS;
  try {
    return normalizeMediaDisplaySettings(JSON.parse(value) as unknown);
  } catch {
    return DEFAULT_MEDIA_DISPLAY_SETTINGS;
  }
}

/**
 * サムネイル、回線別取得、モザイクの設定を端末内へ保存する。
 * @param settings 保存する表示設定。
 */
export async function saveMediaDisplaySettings(settings: MediaDisplaySettings) {
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(normalizeMediaDisplaySettings(settings)));
}

/**
 * 設定値に対応するサムネイル幅を返す。
 * @param size 設定画面で選択したサイズ。
 * @returns サムネイル幅のピクセル値。
 */
export function getThumbnailWidth(size: ThumbnailSize) {
  return THUMBNAIL_WIDTHS[size];
}

export type PortableMediaSettings = Omit<MediaDisplaySettings, "saveDirectoryUri" | "saveDirectoryName">;

/** 書き出し・復元の両方で、端末固有の保存先を除いた移行対象だけを選ぶ。 */
export function createPortableMediaSettings(mediaSettings: MediaDisplaySettings): PortableMediaSettings {
  return {
    thumbnailSize: mediaSettings.thumbnailSize,
    alwaysDeferThumbnails: mediaSettings.alwaysDeferThumbnails,
    deferThumbnailsOnCellular: mediaSettings.deferThumbnailsOnCellular,
    imageDownloadSizeLimitEnabled: mediaSettings.imageDownloadSizeLimitEnabled,
    imageDownloadSizeLimitMb: mediaSettings.imageDownloadSizeLimitMb,
    allowUnknownImageSize: mediaSettings.allowUnknownImageSize,
    saveMediaImmediately: mediaSettings.saveMediaImmediately,
    hideGore: mediaSettings.hideGore,
    hideAdult: mediaSettings.hideAdult,
    hideUnclassified: mediaSettings.hideUnclassified,
    mosaicEnabled: mediaSettings.mosaicEnabled,
    negativeThreshold: mediaSettings.negativeThreshold,
  };
}
