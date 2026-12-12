export type ThemeBackgroundImageInput = {
  uri: string;
  fileName?: string | null;
  fileSize?: number | null;
  mimeType?: string | null;
  webFile?: Blob | null;
};

export type StoredThemeBackgroundImage = {
  id: string;
  uri: string;
};

export const MAX_THEME_BACKGROUND_IMAGE_BYTES = 25 * 1024 * 1024;
