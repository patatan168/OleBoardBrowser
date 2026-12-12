/** 保存済みの表示設定とその更新操作をアプリ全体へ提供する。 */
import { Image } from "expo-image";
import * as SplashScreen from "expo-splash-screen";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, Appearance, Platform, StyleSheet, useColorScheme, View } from "react-native";
import { createSerialTaskQueue } from "@/functions/common/serialTaskQueue";
import { applyScreenOrientation } from "@/functions/settings/screenOrientation";
import {
  deleteThemeBackgroundImage,
  loadThemeBackgroundImageUri,
  releaseThemeBackgroundImageUri,
  saveThemeBackgroundImage,
} from "@/functions/settings/themeBackgroundImage";
import {
  MAX_THEME_BACKGROUND_IMAGE_BYTES,
  type ThemeBackgroundImageInput,
} from "@/functions/settings/themeBackgroundImageTypes";
import {
  DEFAULT_THEME_PALETTES,
  DEFAULT_THEME_SETTINGS,
  isThemeBackgroundImageVisible,
  type LandscapeFooterPosition,
  loadThemeSettings,
  normalizeThemeSettings,
  type ScreenOrientationMode,
  saveThemeSettings,
  type ThemeMode,
  type ThemePalette,
  type ThemeSettings,
  type ThemeVariant,
} from "@/functions/settings/themeSettings";

export type ResolvedTheme = "light" | "dark";

type AppThemeVisualContextValue = {
  resolvedTheme: ResolvedTheme;
  resolvedOuterTheme: ResolvedTheme;
  isDark: boolean;
  isOuterDark: boolean;
  palette: ThemePalette;
  customColorsEnabled: boolean;
  backgroundImageVisible: boolean;
};

type AppThemeSurfaceContextValue = {
  responseSurfaceOpacity: number;
  visitedSurfaceOpacity: number;
};

type ThemeLoadState = { status: "loading" | "ready" } | { status: "failed"; message: string };

type AppThemeSettingsContextValue = {
  settings: ThemeSettings;
  mode: ThemeMode;
  outerMode: ThemeMode;
  backgroundImageUri: string | null;
  hasBackgroundImage: boolean;
  setMode: (mode: ThemeMode) => Promise<void>;
  setOuterMode: (mode: ThemeMode) => Promise<void>;
  setLandscapeFooterPosition: (position: LandscapeFooterPosition) => Promise<void>;
  setLandscapeButtonHeight: (target: "header" | "footer", height: number) => Promise<void>;
  setScreenOrientation: (mode: ScreenOrientationMode) => Promise<void>;
  setFullscreenEnabled: (enabled: boolean) => Promise<void>;
  setCustomColorsEnabled: (enabled: boolean) => Promise<void>;
  setCustomPalette: (variant: ThemeVariant, palette: Partial<ThemePalette>) => Promise<void>;
  setBackgroundImageOpacity: (opacity: number) => Promise<void>;
  setResponseSurfaceOpacity: (opacity: number) => Promise<void>;
  setVisitedSurfaceOpacity: (opacity: number) => Promise<void>;
  setBackgroundImage: (input: ThemeBackgroundImageInput) => Promise<void>;
  removeBackgroundImage: () => Promise<void>;
  replaceThemeSettings: (settings: ThemeSettings) => Promise<void>;
  themeLoadState: ThemeLoadState;
  reloadThemeSettings: () => Promise<void>;
};

const AppThemeVisualContext = createContext<AppThemeVisualContextValue | null>(null);
const AppThemeSurfaceContext = createContext<AppThemeSurfaceContextValue | null>(null);
const AppThemeSettingsContext = createContext<AppThemeSettingsContextValue | null>(null);

/** ネイティブ部品が端末テーマではなく、選択したアプリテーマの配色を使うよう同期する。 */
function applyNativeColorScheme(mode: ThemeMode) {
  if (Platform.OS === "web") return;
  Appearance.setColorScheme(mode === "automatic" ? "unspecified" : mode);
}

const THEME_NOT_LOADED_MESSAGE = "テーマ設定を読み込めないため変更を保存していません。配色設定で再試行してください。";

/** 保存設定と端末設定から、アプリ全体で利用するテーマを提供する。 */
export function AppThemeProvider({ children }: { children: ReactNode }) {
  const systemScheme = useColorScheme();
  const [settings, setSettings] = useState<ThemeSettings>(DEFAULT_THEME_SETTINGS);
  const [backgroundImageUri, setBackgroundImageUri] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [themeLoadState, setThemeLoadState] = useState<ThemeLoadState>({ status: "loading" });
  const latestSettingsRef = useRef<ThemeSettings | null>(null);
  const mountedRef = useRef(false);
  const [enqueueSettings] = useState(createSerialTaskQueue);
  const [enqueueBackgroundImage] = useState(createSerialTaskQueue);

  /** 読込失敗後は、保存実値と背景画像の参照を確認してから編集を再開する。 */
  const reloadThemeSettings = useCallback(
    () =>
      enqueueSettings(async () => {
        if (!mountedRef.current || latestSettingsRef.current) return;
        setThemeLoadState({ status: "loading" });
        let backgroundUri: string | null = null;
        try {
          let stored = await loadThemeSettings();
          if (!mountedRef.current) return;
          if (stored.backgroundImageId) {
            try {
              backgroundUri = await loadThemeBackgroundImageUri(stored.backgroundImageId);
              if (!mountedRef.current) return;
              if (!backgroundUri) {
                const cleared = { ...stored, backgroundImageId: null };
                await saveThemeSettings(cleared);
                stored = cleared;
              }
            } catch {
              // 一時的な画像読込・書込障害では保存済みの参照を維持する。
            }
          }
          if (!mountedRef.current) return;
          await applyScreenOrientation(stored.screenOrientation).catch(() => {
            if (mountedRef.current) {
              Alert.alert("画面の向き", "保存した画面の向きを適用できませんでした。設定から選び直してください。");
            }
          });
          if (!mountedRef.current) return;
          applyNativeColorScheme(stored.mode);
          latestSettingsRef.current = stored;
          setSettings(stored);
          setBackgroundImageUri(backgroundUri);
          backgroundUri = null;
          setThemeLoadState({ status: "ready" });
        } catch {
          if (!mountedRef.current) return;
          await applyScreenOrientation(DEFAULT_THEME_SETTINGS.screenOrientation).catch(() => {
            if (mountedRef.current) {
              Alert.alert("画面の向き", "画面の向きを適用できませんでした。設定から選び直してください。");
            }
          });
          if (!mountedRef.current) return;
          applyNativeColorScheme(DEFAULT_THEME_SETTINGS.mode);
          setThemeLoadState({
            status: "failed",
            message: "テーマ設定を読み込めませんでした。保存済みのデータは変更していません。",
          });
        } finally {
          if (backgroundUri) releaseThemeBackgroundImageUri(backgroundUri);
          if (mountedRef.current) setReady(true);
        }
      }),
    [enqueueSettings],
  );

  useEffect(() => {
    mountedRef.current = true;
    void reloadThemeSettings();
    return () => {
      mountedRef.current = false;
    };
  }, [reloadThemeSettings]);

  useEffect(() => () => releaseThemeBackgroundImageUri(backgroundImageUri), [backgroundImageUri]);

  useEffect(() => {
    if (ready && Platform.OS !== "web") void SplashScreen.hideAsync().catch(() => undefined);
  }, [ready]);

  /** 最新の保存設定を編集し、保存が失敗した変更だけを表示とOSから戻す。 */
  const updateSettings = useCallback(
    (createNext: (current: ThemeSettings) => ThemeSettings, restoreBackup = false) =>
      enqueueSettings(async () => {
        const previous = latestSettingsRef.current;
        if (!previous && !restoreBackup) throw new Error(THEME_NOT_LOADED_MESSAGE);
        const stored = previous ?? (await loadThemeSettings({ recoverInvalid: true }));
        const next = normalizeThemeSettings(createNext(stored));
        const previousDisplay = previous ?? DEFAULT_THEME_SETTINGS;
        if (!previous || next.screenOrientation !== previousDisplay.screenOrientation) {
          await applyScreenOrientation(next.screenOrientation);
        }
        if (next.mode !== previousDisplay.mode) applyNativeColorScheme(next.mode);
        setSettings(next);
        try {
          await saveThemeSettings(next);
        } catch (reason) {
          if (next.screenOrientation !== previousDisplay.screenOrientation) {
            await applyScreenOrientation(previousDisplay.screenOrientation).catch(() => {
              Alert.alert("画面の向き", "元の画面の向きへ戻せませんでした。設定から選び直してください。");
            });
          }
          if (next.mode !== previousDisplay.mode) applyNativeColorScheme(previousDisplay.mode);
          setSettings(previousDisplay);
          throw reason;
        }
        latestSettingsRef.current = next;
        if (!previous) {
          const uri = next.backgroundImageId
            ? await loadThemeBackgroundImageUri(next.backgroundImageId).catch(() => null)
            : null;
          if (mountedRef.current) {
            setBackgroundImageUri(uri);
            setThemeLoadState({ status: "ready" });
          } else {
            releaseThemeBackgroundImageUri(uri);
          }
        }
      }),
    [enqueueSettings],
  );

  /** 背景画像の保存・参照の更新・旧画像の削除を直列化する。 */
  const setBackgroundImage = useCallback(
    async (input: ThemeBackgroundImageInput) => {
      if (
        input.fileSize !== null &&
        input.fileSize !== undefined &&
        input.fileSize > MAX_THEME_BACKGROUND_IMAGE_BYTES
      ) {
        throw new Error("背景画像は25MB以下を選択してください");
      }
      return enqueueBackgroundImage(async () => {
        const previous = latestSettingsRef.current;
        if (!previous) throw new Error(THEME_NOT_LOADED_MESSAGE);
        const stored = await saveThemeBackgroundImage(input);
        try {
          await updateSettings((current) => ({ ...current, backgroundImageId: stored.id }));
        } catch (reason) {
          releaseThemeBackgroundImageUri(stored.uri);
          await deleteThemeBackgroundImage(stored.id).catch(() => undefined);
          throw reason;
        }
        if (mountedRef.current) setBackgroundImageUri(stored.uri);
        else releaseThemeBackgroundImageUri(stored.uri);
        if (previous.backgroundImageId && previous.backgroundImageId !== stored.id) {
          await deleteThemeBackgroundImage(previous.backgroundImageId).catch(() => undefined);
        }
      });
    },
    [enqueueBackgroundImage, updateSettings],
  );

  /** 保存設定から背景画像を外してから、管理中の画像本体を削除する。 */
  const removeBackgroundImage = useCallback(
    () =>
      enqueueBackgroundImage(async () => {
        const previous = latestSettingsRef.current;
        if (!previous) throw new Error(THEME_NOT_LOADED_MESSAGE);
        if (!previous.backgroundImageId) return;
        await updateSettings((current) => ({ ...current, backgroundImageId: null }));
        setBackgroundImageUri(null);
        await deleteThemeBackgroundImage(previous.backgroundImageId).catch(() => undefined);
      }),
    [enqueueBackgroundImage, updateSettings],
  );

  /** バックアップのテーマ設定を適用し、読み込める端末内の背景画像は引き継ぐ。 */
  const replaceThemeSettings = useCallback(
    (nextSettings: ThemeSettings) =>
      enqueueBackgroundImage(() =>
        updateSettings((current) => ({ ...nextSettings, backgroundImageId: current.backgroundImageId }), true),
      ),
    [enqueueBackgroundImage, updateSettings],
  );

  const setMode = useCallback(
    (mode: ThemeMode) => updateSettings((current) => ({ ...current, mode })),
    [updateSettings],
  );
  const setOuterMode = useCallback(
    (outerMode: ThemeMode) => updateSettings((current) => ({ ...current, outerMode })),
    [updateSettings],
  );
  /** 回転に対応していることを確認してから向きを反映・保存する。 */
  const setScreenOrientation = useCallback(
    (screenOrientation: ScreenOrientationMode) => updateSettings((current) => ({ ...current, screenOrientation })),
    [updateSettings],
  );
  /** 横画面のフッター位置を保存し、縦画面では下部配置を維持する。 */
  const setLandscapeFooterPosition = useCallback(
    (landscapeFooterPosition: LandscapeFooterPosition) =>
      updateSettings((current) => ({ ...current, landscapeFooterPosition })),
    [updateSettings],
  );
  /** 横画面の上部または左右フッターボタン高を即時反映・保存し、保存失敗時は元へ戻す。 */
  const setLandscapeButtonHeight = useCallback(
    (target: "header" | "footer", height: number) =>
      updateSettings((current) => ({
        ...current,
        [target === "header" ? "landscapeHeaderButtonHeight" : "landscapeFooterButtonHeight"]: height,
      })),
    [updateSettings],
  );
  /** フルスクリーンを即時反映し、保存失敗時は元の表示へ戻す。 */
  const setFullscreenEnabled = useCallback(
    (fullscreenEnabled: boolean) => updateSettings((current) => ({ ...current, fullscreenEnabled })),
    [updateSettings],
  );
  const setCustomColorsEnabled = useCallback(
    (customColorsEnabled: boolean) => updateSettings((current) => ({ ...current, customColorsEnabled })),
    [updateSettings],
  );
  const setCustomPalette = useCallback(
    (variant: ThemeVariant, nextPalette: Partial<ThemePalette>) =>
      updateSettings((current) => ({
        ...current,
        customPalettes: {
          ...current.customPalettes,
          [variant]: { ...current.customPalettes[variant], ...nextPalette },
        },
      })),
    [updateSettings],
  );
  const setBackgroundImageOpacity = useCallback(
    (backgroundImageOpacity: number) => updateSettings((current) => ({ ...current, backgroundImageOpacity })),
    [updateSettings],
  );
  const setResponseSurfaceOpacity = useCallback(
    (responseSurfaceOpacity: number) => updateSettings((current) => ({ ...current, responseSurfaceOpacity })),
    [updateSettings],
  );
  const setVisitedSurfaceOpacity = useCallback(
    (visitedSurfaceOpacity: number) => updateSettings((current) => ({ ...current, visitedSurfaceOpacity })),
    [updateSettings],
  );

  // 静的HTMLの生成時には端末配色が分からないため、Webは起動用の覆いを外す時点で反映する。
  const systemIsDark = systemScheme === "dark" && (Platform.OS !== "web" || ready);
  const resolvedTheme: ResolvedTheme =
    settings.mode === "automatic" ? (systemIsDark ? "dark" : "light") : settings.mode;
  const resolvedOuterTheme: ResolvedTheme = settings.outerMode === "automatic" ? resolvedTheme : settings.outerMode;
  const selectedPalette = settings.customColorsEnabled
    ? settings.customPalettes[resolvedTheme]
    : DEFAULT_THEME_PALETTES[resolvedTheme];
  const {
    background: paletteBackground,
    surface: paletteSurface,
    text: paletteText,
    secondaryText: paletteSecondaryText,
    link: paletteLink,
  } = selectedPalette;
  // 正規化で配色オブジェクトが再生成されても、表示色が同じ間はvisual購読者へ更新を伝播しない。
  const palette = useMemo<ThemePalette>(
    () => ({
      background: paletteBackground,
      surface: paletteSurface,
      text: paletteText,
      secondaryText: paletteSecondaryText,
      link: paletteLink,
    }),
    [paletteBackground, paletteLink, paletteSecondaryText, paletteSurface, paletteText],
  );
  const hasBackgroundImage = Boolean(settings.backgroundImageId);
  const backgroundImageVisible = isThemeBackgroundImageVisible(settings, backgroundImageUri);
  const visualValue = useMemo<AppThemeVisualContextValue>(
    () => ({
      resolvedTheme,
      resolvedOuterTheme,
      isDark: resolvedTheme === "dark",
      isOuterDark: resolvedOuterTheme === "dark",
      palette,
      customColorsEnabled: settings.customColorsEnabled,
      backgroundImageVisible,
    }),
    [backgroundImageVisible, palette, resolvedOuterTheme, resolvedTheme, settings.customColorsEnabled],
  );
  const surfaceValue = useMemo<AppThemeSurfaceContextValue>(
    () => ({
      responseSurfaceOpacity: settings.responseSurfaceOpacity,
      visitedSurfaceOpacity: settings.visitedSurfaceOpacity,
    }),
    [settings.responseSurfaceOpacity, settings.visitedSurfaceOpacity],
  );
  const settingsValue = useMemo<AppThemeSettingsContextValue>(
    () => ({
      settings,
      mode: settings.mode,
      outerMode: settings.outerMode,
      backgroundImageUri,
      hasBackgroundImage,
      setMode,
      setOuterMode,
      setLandscapeFooterPosition,
      setLandscapeButtonHeight,
      setScreenOrientation,
      setFullscreenEnabled,
      setCustomColorsEnabled,
      setCustomPalette,
      setBackgroundImageOpacity,
      setResponseSurfaceOpacity,
      setVisitedSurfaceOpacity,
      setBackgroundImage,
      removeBackgroundImage,
      replaceThemeSettings,
      themeLoadState,
      reloadThemeSettings,
    }),
    [
      backgroundImageUri,
      hasBackgroundImage,
      removeBackgroundImage,
      replaceThemeSettings,
      themeLoadState,
      reloadThemeSettings,
      setBackgroundImageOpacity,
      setResponseSurfaceOpacity,
      setVisitedSurfaceOpacity,
      setBackgroundImage,
      setCustomColorsEnabled,
      setCustomPalette,
      setMode,
      setOuterMode,
      setLandscapeFooterPosition,
      setLandscapeButtonHeight,
      setScreenOrientation,
      setFullscreenEnabled,
      settings,
    ],
  );

  // ネイティブはOSのSplashを維持する。WebはSSR内容を残しつつ同色の不透明面で配色反転を隠す。
  if (!ready && Platform.OS !== "web") return null;
  return (
    <AppThemeSettingsContext.Provider value={settingsValue}>
      <AppThemeSurfaceContext.Provider value={surfaceValue}>
        <AppThemeVisualContext.Provider value={visualValue}>
          <View style={[styles.root, { backgroundColor: palette.background }]}>
            {backgroundImageVisible ? (
              <Image
                accessibilityLabel=""
                accessible={false}
                contentFit="cover"
                pointerEvents="none"
                source={{ uri: backgroundImageUri ?? undefined }}
                style={[styles.backgroundImage, { opacity: settings.backgroundImageOpacity }]}
              />
            ) : null}
            <View style={styles.content}>{children}</View>
            {!ready ? (
              <View accessibilityLabel="表示テーマを準備中" style={styles.webStartupOverlay}>
                <ActivityIndicator color="#ffffff" size="large" />
              </View>
            ) : null}
          </View>
        </AppThemeVisualContext.Provider>
      </AppThemeSurfaceContext.Provider>
    </AppThemeSettingsContext.Provider>
  );
}

/** 画面描画に必要な解決済みテーマだけを購読する。 */
export function useAppTheme() {
  const context = useContext(AppThemeVisualContext);
  if (!context) throw new Error("useAppTheme must be used within AppThemeProvider");
  return context;
}

/** レス面と既読面の不透明度だけを購読する。 */
export function useAppThemeSurfaceSettings() {
  const context = useContext(AppThemeSurfaceContext);
  if (!context) throw new Error("useAppThemeSurfaceSettings must be used within AppThemeProvider");
  return context;
}

/** 永続テーマ設定、背景画像状態、設定更新操作だけを購読する。 */
export function useAppThemeSettings() {
  const context = useContext(AppThemeSettingsContext);
  if (!context) throw new Error("useAppThemeSettings must be used within AppThemeProvider");
  return context;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#020a37" },
  content: { flex: 1 },
  backgroundImage: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  webStartupOverlay: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 10_000,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#020a37",
  },
});
