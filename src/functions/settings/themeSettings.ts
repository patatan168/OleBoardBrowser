/** 表示テーマとシステムバー設定の保存・正規化を担当する。 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { parseStoredSettingsJson } from "../common/parseStoredSettingsJson.ts";

const STORAGE_KEY = "theme-settings-v1";

export type LandscapeFooterPosition = "left" | "right" | "bottom";

export type ScreenOrientationMode = "portrait" | "landscape" | "automatic";

export const LANDSCAPE_BUTTON_HEIGHT_MIN = 36;
export const LANDSCAPE_BUTTON_HEIGHT_MAX = 96;
export const LANDSCAPE_BUTTON_HEIGHT_STEP = 2;
export const DEFAULT_LANDSCAPE_BUTTON_HEIGHT = 48;

export type ThemeMode = "automatic" | "light" | "dark";
export type ThemeVariant = Exclude<ThemeMode, "automatic">;

export type ThemePalette = {
  background: string;
  surface: string;
  text: string;
  secondaryText: string;
  link: string;
};

export type ThemePalettes = Record<ThemeVariant, ThemePalette>;

export const DEFAULT_THEME_MODE: ThemeMode = "automatic";

export const DEFAULT_THEME_PALETTES: ThemePalettes = {
  light: {
    background: "#f8fafc",
    surface: "#ffffff",
    text: "#0f172a",
    secondaryText: "#64748b",
    link: "#2563eb",
  },
  dark: {
    background: "#0b0f16",
    surface: "#151a23",
    text: "#f1f5f9",
    secondaryText: "#a8b3c4",
    link: "#60a5fa",
  },
};

export const DEFAULT_BACKGROUND_IMAGE_OPACITY = 0.35;

/** 背景画像を状態色越しに残しつつ、既読・強調状態を判別できる不透明度。 */
export const BACKGROUND_IMAGE_STATE_SURFACE_OPACITY = 0.72;
/** 背景画像をレス面越しに残しつつ、本文を読みやすく保つ既定の不透明度。 */
export const DEFAULT_RESPONSE_SURFACE_OPACITY = 0.84;
/** 背景画像上で既読状態を判別しつつ、画像も残す既定の不透明度。 */
export const DEFAULT_VISITED_SURFACE_OPACITY = BACKGROUND_IMAGE_STATE_SURFACE_OPACITY;
/** 一覧と設定プレビューで共有する、ライト・ダーク別の既読面色。 */
export const VISITED_SURFACE_COLORS = { light: "#eff6ff", dark: "#172554" } as const;

export type ThemeSettings = {
  mode: ThemeMode;
  outerMode: ThemeMode;
  screenOrientation: ScreenOrientationMode;
  landscapeFooterPosition: LandscapeFooterPosition;
  landscapeHeaderButtonHeight: number;
  landscapeFooterButtonHeight: number;
  fullscreenEnabled: boolean;
  customColorsEnabled: boolean;
  customPalettes: ThemePalettes;
  backgroundImageId: string | null;
  backgroundImageOpacity: number;
  responseSurfaceOpacity: number;
  visitedSurfaceOpacity: number;
};

export const DEFAULT_THEME_SETTINGS: ThemeSettings = {
  mode: DEFAULT_THEME_MODE,
  outerMode: DEFAULT_THEME_MODE,
  screenOrientation: "portrait",
  landscapeFooterPosition: "right",
  landscapeHeaderButtonHeight: DEFAULT_LANDSCAPE_BUTTON_HEIGHT,
  landscapeFooterButtonHeight: DEFAULT_LANDSCAPE_BUTTON_HEIGHT,
  fullscreenEnabled: false,
  customColorsEnabled: false,
  customPalettes: DEFAULT_THEME_PALETTES,
  backgroundImageId: null,
  backgroundImageOpacity: DEFAULT_BACKGROUND_IMAGE_OPACITY,
  responseSurfaceOpacity: DEFAULT_RESPONSE_SURFACE_OPACITY,
  visitedSurfaceOpacity: DEFAULT_VISITED_SURFACE_OPACITY,
};

/** 3桁または6桁の16進色を、6桁の小文字表記へ正規化する。 */
export function normalizeHexColor(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const input = value.trim();
  const shortMatch = /^#([0-9a-f]{3})$/iu.exec(input);
  if (shortMatch) {
    const [red, green, blue] = shortMatch[1] ?? "";
    return `#${red}${red}${green}${green}${blue}${blue}`.toLowerCase();
  }
  return /^#[0-9a-f]{6}$/iu.test(input) ? input.toLowerCase() : null;
}

/** 16進色へ指定した不透明度を付けたReact Native互換色を返す。 */
export function withColorOpacity(color: string, opacity: number): string {
  const normalized = normalizeHexColor(color) ?? "#000000";
  const alpha = Math.min(1, Math.max(0, Number.isFinite(opacity) ? opacity : 1));
  if (alpha >= 1) return normalized;
  const red = Number.parseInt(normalized.slice(1, 3), 16);
  const green = Number.parseInt(normalized.slice(3, 5), 16);
  const blue = Number.parseInt(normalized.slice(5, 7), 16);
  return `rgba(${red}, ${green}, ${blue}, ${Math.round(alpha * 100) / 100})`;
}

/** 背景画像の表示中だけ、既読や強調などの状態面を半透明へ変換する。 */
export function resolveThemeStateSurfaceColor(
  color: string,
  backgroundImageVisible: boolean,
  opacity = BACKGROUND_IMAGE_STATE_SURFACE_OPACITY,
): string {
  return backgroundImageVisible ? withColorOpacity(color, opacity) : color;
}

/** 保存済み背景画像を実際に描画し、前景面を透過すべき状態かを返す。 */
export function isThemeBackgroundImageVisible(
  settings: Pick<ThemeSettings, "backgroundImageId" | "backgroundImageOpacity">,
  backgroundImageUri: string | null,
): boolean {
  return Boolean(settings.backgroundImageId && backgroundImageUri && settings.backgroundImageOpacity > 0);
}

/** 保存値を既定色で補完し、利用可能なカラーパレットへ変換する。 */
function normalizeThemePalette(value: unknown, fallback: ThemePalette): ThemePalette {
  const palette = value && typeof value === "object" ? (value as Partial<ThemePalette>) : {};
  return {
    background: normalizeHexColor(palette.background) ?? fallback.background,
    surface: normalizeHexColor(palette.surface) ?? fallback.surface,
    text: normalizeHexColor(palette.text) ?? fallback.text,
    secondaryText: normalizeHexColor(palette.secondaryText) ?? fallback.secondaryText,
    link: normalizeHexColor(palette.link) ?? fallback.link,
  };
}

/** 保存済み画像だけを参照できる安全な識別子へ正規化する。 */
function normalizeBackgroundImageId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const id = value.trim();
  return /^[a-z0-9][a-z0-9._-]{0,127}$/iu.test(id) ? id : null;
}

/** 背景画像の不透明度を0〜1へ補正する。 */
function normalizeOpacity(value: unknown, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.round(Math.min(1, Math.max(0, value)) * 100) / 100;
}

/** 横画面のボタン高を有限数に限定し、36〜96dp・2dp刻みへ補正する。 */
function normalizeLandscapeButtonHeight(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULT_LANDSCAPE_BUTTON_HEIGHT;
  const clamped = Math.min(LANDSCAPE_BUTTON_HEIGHT_MAX, Math.max(LANDSCAPE_BUTTON_HEIGHT_MIN, value));
  return (
    LANDSCAPE_BUTTON_HEIGHT_MIN +
    Math.round((clamped - LANDSCAPE_BUTTON_HEIGHT_MIN) / LANDSCAPE_BUTTON_HEIGHT_STEP) * LANDSCAPE_BUTTON_HEIGHT_STEP
  );
}

/** 保存値を利用可能なテーマ設定へ正規化する。 */
export function normalizeThemeMode(value: unknown): ThemeMode {
  return value === "light" || value === "dark" || value === "automatic" ? value : DEFAULT_THEME_MODE;
}

/** 保存値を表示・外周テーマ設定へ正規化する。 */
export function normalizeThemeSettings(value: unknown): ThemeSettings {
  if (!value || typeof value !== "object") return DEFAULT_THEME_SETTINGS;
  const settings = value as Partial<ThemeSettings>;
  const palettes =
    settings.customPalettes && typeof settings.customPalettes === "object"
      ? (settings.customPalettes as Partial<ThemePalettes>)
      : {};
  return {
    mode: normalizeThemeMode(settings.mode),
    outerMode: normalizeThemeMode(settings.outerMode),
    screenOrientation:
      settings.screenOrientation === "landscape" || settings.screenOrientation === "automatic"
        ? settings.screenOrientation
        : "portrait",
    landscapeFooterPosition:
      settings.landscapeFooterPosition === "left" || settings.landscapeFooterPosition === "bottom"
        ? settings.landscapeFooterPosition
        : "right",
    landscapeHeaderButtonHeight: normalizeLandscapeButtonHeight(settings.landscapeHeaderButtonHeight),
    landscapeFooterButtonHeight: normalizeLandscapeButtonHeight(settings.landscapeFooterButtonHeight),
    fullscreenEnabled: settings.fullscreenEnabled === true,
    customColorsEnabled: settings.customColorsEnabled === true,
    customPalettes: {
      light: normalizeThemePalette(palettes.light, DEFAULT_THEME_PALETTES.light),
      dark: normalizeThemePalette(palettes.dark, DEFAULT_THEME_PALETTES.dark),
    },
    backgroundImageId: normalizeBackgroundImageId(settings.backgroundImageId),
    backgroundImageOpacity: normalizeOpacity(settings.backgroundImageOpacity, DEFAULT_BACKGROUND_IMAGE_OPACITY),
    responseSurfaceOpacity: normalizeOpacity(settings.responseSurfaceOpacity, DEFAULT_RESPONSE_SURFACE_OPACITY),
    visitedSurfaceOpacity: normalizeOpacity(settings.visitedSurfaceOpacity, DEFAULT_VISITED_SURFACE_OPACITY),
  };
}

/** 背景画像本体を含めない設定バックアップ用のテーマ設定を返す。 */
export function createPortableThemeSettings(settings: ThemeSettings): ThemeSettings {
  return { ...normalizeThemeSettings(settings), backgroundImageId: null };
}

/**
 * 端末に保存されたテーマ設定を読み込む。
 * @param recoverInvalid 明示的なバックアップ復元で、破損した値を置き換える場合だけ指定する。
 * @throws 通常の読込で形式が破損している場合、またはストレージ自体の読込に失敗した場合。
 */
export async function loadThemeSettings({ recoverInvalid = false } = {}): Promise<ThemeSettings> {
  const value = await AsyncStorage.getItem(STORAGE_KEY);
  if (value === null) return DEFAULT_THEME_SETTINGS;
  try {
    return normalizeThemeSettings(parseStoredSettingsJson(value, "object", "テーマ設定"));
  } catch (reason) {
    if (recoverInvalid) return DEFAULT_THEME_SETTINGS;
    throw reason;
  }
}

/**
 * テーマ設定を端末へ保存する。
 * @param settings 保存する表示・外周テーマ。
 */
export async function saveThemeSettings(settings: ThemeSettings) {
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(normalizeThemeSettings(settings)));
}
