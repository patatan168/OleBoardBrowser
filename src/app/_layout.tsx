/** アプリの起動処理と保存設定に応じたシステムバー表示を管理する。 */

import { totalMemory } from "expo-device";
import { NavigationBar } from "expo-navigation-bar";
import { Slot } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import * as SystemUI from "expo-system-ui";
import { useEffect } from "react";
import { AppState, Platform, StyleSheet, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { initialWindowMetrics, SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";
import { MediaPreviewCacheProvider } from "@/components/media/MediaPreviewCacheProvider";
import { GestureFeedbackProvider } from "@/components/navigation/GestureFeedbackProvider";
import { AppThemeProvider, useAppTheme, useAppThemeSettings } from "@/components/theme/AppThemeProvider";
import { useAppFontReady } from "@/components/theme/useAppFontReady";
import { clearThreadPresentationLazyCaches } from "@/components/thread/threadPresentationLazyCache";
import { TutorialProvider } from "@/components/tutorial/TutorialProvider";
import { APP_BACKGROUND_COLORS } from "@/constants/theme";
import { syncBackgroundDatTaskRegistration } from "@/functions/backgroundDat/backgroundDatTask";
import { isAndroidMemoryPressure } from "@/functions/common/androidMemoryPressure";
import { releaseRegisteredRuntimeMemory } from "@/functions/common/runtimeMemoryCleanup";
import { releaseMediaPreviewRuntimeMemory } from "@/functions/media/mediaPreviewCache";
import { migrateBoardFavoriteSearches } from "@/functions/post/postIdentityStorage";
import { migratePrivatePostValues } from "@/functions/post/privatePostStorage";
import { releaseThreadRuntimeMemory } from "@/functions/thread/threadCache";
import { configureThreadMemoryCacheLimit } from "@/functions/thread/threadMemoryCacheBudget";

configureThreadMemoryCacheLimit(totalMemory);

// 保存テーマを反映する前の画面を露出させない。Expo 57の推奨どおりモジュール評価時に呼ぶ。
void SplashScreen.preventAutoHideAsync().catch(() => undefined);

/** 起動時に保存設定とOS側のバックグラウンドタスク登録を一致させる。 */
function BackgroundDatTaskManager() {
  useEffect(() => {
    void syncBackgroundDatTaskRegistration().catch(() => undefined);
  }, []);
  return null;
}

/** 再生成可能なスレッド・画像メモリを解放し、端末保存データだけを維持する。 */
function releaseRecreatableRuntimeMemory() {
  releaseRegisteredRuntimeMemory();
  releaseThreadRuntimeMemory();
  return releaseMediaPreviewRuntimeMemory();
}

/** バックグラウンド遷移とiOSのメモリ警告で、再生成できる実行時メモリを解放する。 */
function RuntimeMemoryManager() {
  useEffect(() => {
    if (Platform.OS === "web") return;
    let pressureInterval: ReturnType<typeof setInterval> | null = null;
    const checkAndroidMemoryPressure = () => {
      if (!isAndroidMemoryPressure()) return;
      releaseThreadRuntimeMemory();
      clearThreadPresentationLazyCaches();
    };
    const startPressureChecks = () => {
      if (Platform.OS !== "android" || pressureInterval !== null) return;
      checkAndroidMemoryPressure();
      pressureInterval = setInterval(checkAndroidMemoryPressure, 15_000);
    };
    const stopPressureChecks = () => {
      if (pressureInterval === null) return;
      clearInterval(pressureInterval);
      pressureInterval = null;
    };
    if (AppState.currentState === "active") startPressureChecks();
    const appStateSubscription = AppState.addEventListener("change", (state) => {
      if (state === "active") startPressureChecks();
      else stopPressureChecks();
      if (state === "background") void releaseRecreatableRuntimeMemory();
    });
    const memoryWarningSubscription =
      Platform.OS === "ios"
        ? AppState.addEventListener("memoryWarning", () => {
            void releaseRecreatableRuntimeMemory();
          })
        : null;
    return () => {
      stopPressureChecks();
      appStateSubscription.remove();
      memoryWarningSubscription?.remove();
    };
  }, []);
  return null;
}

/** 透過システムバーの背面とアイコン色を、端末の配色へ同期する。 */
function SystemChrome() {
  const { isOuterDark } = useAppTheme();
  const { settings } = useAppThemeSettings();
  const fullscreenEnabled = Platform.OS === "android" && settings.fullscreenEnabled;
  const insets = useSafeAreaInsets();
  const backgroundColor = isOuterDark ? APP_BACKGROUND_COLORS.dark : APP_BACKGROUND_COLORS.light;

  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(backgroundColor);
  }, [backgroundColor]);

  return (
    <>
      <StatusBar style={isOuterDark ? "light" : "dark"} hidden={fullscreenEnabled} />
      <NavigationBar hidden={fullscreenEnabled} />
      {!fullscreenEnabled && insets.top > 0 ? (
        <View style={[styles.topSystemArea, { height: insets.top, backgroundColor }]} />
      ) : null}
      {!fullscreenEnabled && insets.bottom > 0 ? (
        <View style={[styles.bottomSystemArea, { height: insets.bottom, backgroundColor }]} />
      ) : null}
    </>
  );
}

/** システムバーの表示設定を反映し、安全領域を子画面へ提供する。 */
export default function RootLayout() {
  const fontReady = useAppFontReady();
  useEffect(() => {
    void migratePrivatePostValues().catch(() => undefined);
    void migrateBoardFavoriteSearches().catch(() => undefined);
  }, []);
  if (!fontReady) return null;

  return (
    <GestureHandlerRootView style={styles.container}>
      <SafeAreaProvider
        initialMetrics={initialWindowMetrics}
        style={Platform.OS === "android" ? styles.fill : styles.container}
      >
        <MediaPreviewCacheProvider>
          <AppThemeProvider>
            <BackgroundDatTaskManager />
            <RuntimeMemoryManager />
            <ThemedApp />
          </AppThemeProvider>
        </MediaPreviewCacheProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

/** 解決済みテーマをルート背景とシステム領域へ反映する。 */
function ThemedApp() {
  const { backgroundImageVisible, customColorsEnabled, isOuterDark, palette } = useAppTheme();
  const standardBackgroundColor = isOuterDark ? APP_BACKGROUND_COLORS.dark : APP_BACKGROUND_COLORS.light;
  const backgroundColor = backgroundImageVisible
    ? "transparent"
    : customColorsEnabled
      ? palette.background
      : standardBackgroundColor;
  const needsBackground = Platform.OS !== "android" || backgroundColor !== palette.background;
  return (
    <View style={[styles.fill, needsBackground && { backgroundColor }]}>
      <SystemChrome />
      <TutorialProvider>
        <GestureFeedbackProvider>
          <Slot />
        </GestureFeedbackProvider>
      </TutorialProvider>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  container: { flex: 1, backgroundColor: APP_BACKGROUND_COLORS.light },
  topSystemArea: {
    position: "absolute",
    top: 0,
    right: 0,
    left: 0,
    zIndex: 10_000,
    pointerEvents: "none",
  },
  bottomSystemArea: {
    position: "absolute",
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 10_000,
    pointerEvents: "none",
  },
});
