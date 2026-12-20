/** はるひ板の認証画面と、投稿処理へ認証情報を返すWebViewの接続を管理する。 */
import { randomUUID } from "expo-crypto";
import { useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { WebView, type WebViewMessageEvent } from "react-native-webview";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { FEEDBACK_COLORS } from "@/constants/feedbackColors";
import { LINK_COLORS } from "@/constants/theme";
import { isTrustedHaruhiAuthMessage, isTrustedHaruhiUrl } from "@/functions/board/haruhi";
import { parseExternalHttpUrl } from "@/functions/common/externalUrlPolicy";
import { hasHaruhiAgreementCookie } from "@/functions/post/haruhiAuthStorage";
import type { HaruhiAuthPanelProps } from "./HaruhiAuthPanel.types";

/** 初回の投稿前確認だけをWebViewで行い、取得した同意鍵をネイティブ投稿へ返す。 */
export function HaruhiAuthPanel({ url, onCancel, onAuthenticated }: HaruhiAuthPanelProps) {
  const { isDark } = useAppTheme();
  const completedRef = useRef(false);
  const challengeRef = useRef<string | null>(null);
  const webViewRef = useRef<WebView<unknown>>(null);
  const [error, setError] = useState("");
  const trustedUrl = isTrustedHaruhiUrl(url);

  /** 同じ公式オリジンから取得した有効なセッションだけを、一度だけ投稿処理へ渡す。 */
  const handleMessage = (event: WebViewMessageEvent) => {
    if (completedRef.current || !isTrustedHaruhiAuthMessage(event.nativeEvent.url, url)) return;
    const challenge = challengeRef.current;
    if (!challenge || event.nativeEvent.data.length > 24 * 1024) return;
    try {
      const state = JSON.parse(event.nativeEvent.data) as {
        type?: string;
        challenge?: string;
        cookie?: string;
        userAgent?: string;
      };
      if (
        state.type !== "haruhi-auth-state" ||
        state.challenge !== challenge ||
        typeof state.cookie !== "string" ||
        typeof state.userAgent !== "string" ||
        !state.userAgent.trim() ||
        state.cookie.length > 16 * 1024 ||
        state.userAgent.length > 2048 ||
        /[\r\n]/u.test(state.cookie + state.userAgent) ||
        !hasHaruhiAgreementCookie(state.cookie)
      ) {
        return;
      }
      completedRef.current = true;
      challengeRef.current = null;
      onAuthenticated({ cookie: state.cookie, userAgent: state.userAgent });
    } catch {
      // 認証ページ内の別メッセージは無視し、次の読み込み完了を待つ。
    }
  };

  /** 認証オリジンのメインフレームに、その読み込み専用の確認値とCookie取得処理を渡す。 */
  const readAuthState = (sourceUrl: string) => {
    const view = webViewRef.current;
    if (!view || completedRef.current || !isTrustedHaruhiAuthMessage(sourceUrl, url)) return;
    const origin = new URL(url).origin;
    const challenge = randomUUID();
    challengeRef.current = challenge;
    view.injectJavaScript(`
      if (window === window.top && window.location.origin === ${JSON.stringify(origin)}) {
        window.ReactNativeWebView.postMessage(JSON.stringify({
          type: "haruhi-auth-state",
          challenge: ${JSON.stringify(challenge)},
          cookie: document.cookie,
          userAgent: navigator.userAgent
        }));
      }
      true;
    `);
  };

  return (
    <View style={[styles.panel, isDark && styles.panelDark]}>
      <View style={[styles.header, isDark && styles.headerDark]}>
        <Pressable accessibilityRole="button" onPress={onCancel} style={styles.cancelButton}>
          <Text style={[styles.cancelText, isDark && styles.cancelTextDark]}>キャンセル</Text>
        </Pressable>
        <Text numberOfLines={1} style={[styles.title, isDark && styles.titleDark]}>
          はるひ板 初回認証
        </Text>
        <View style={styles.headerSpacer} />
      </View>
      <Text style={[styles.notice, isDark && styles.noticeDark]}>
        同意とreCAPTCHAを完了すると、この画面は自動で閉じて投稿を続行します。
      </Text>
      {error ? <Text style={[styles.error, isDark && styles.errorDark]}>{error}</Text> : null}
      <WebView<unknown>
        ref={webViewRef}
        allowFileAccess={false}
        allowFileAccessFromFileURLs={false}
        allowUniversalAccessFromFileURLs={false}
        cacheEnabled
        domStorageEnabled
        javaScriptEnabled
        mixedContentMode="never"
        onError={() => setError("認証画面を読み込めませんでした。通信状態を確認してください。")}
        onHttpError={(event) => setError(`認証画面の読み込みに失敗しました（${event.nativeEvent.statusCode}）`)}
        onLoadEnd={(event) => readAuthState(event.nativeEvent.url)}
        onLoadStart={() => {
          challengeRef.current = null;
        }}
        onMessage={handleMessage}
        // WebViewの既定の外部アプリ起動を使わず、遷移先はコールバックで検証する。
        originWhitelist={["*"]}
        onShouldStartLoadWithRequest={(request) =>
          request.url === "about:blank" || parseExternalHttpUrl(request.url)?.protocol === "https:"
        }
        setSupportMultipleWindows={false}
        sharedCookiesEnabled
        source={trustedUrl ? { uri: url } : undefined}
        startInLoadingState
        thirdPartyCookiesEnabled
        renderLoading={() => (
          <View style={styles.loading}>
            <ActivityIndicator size="large" />
          </View>
        )}
        style={styles.webView}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, zIndex: 20, backgroundColor: "#f8fafc" },
  panelDark: { backgroundColor: "#0b0f16" },
  header: {
    minHeight: 58,
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#cbd5e1",
    backgroundColor: "#fff",
  },
  headerDark: { borderBottomColor: "#303846", backgroundColor: "#171c26" },
  cancelButton: { width: 88, minHeight: 48, alignItems: "center", justifyContent: "center" },
  cancelText: { color: "#2563eb", fontWeight: "600" },
  cancelTextDark: { color: LINK_COLORS.dark },
  title: { flex: 1, minWidth: 0, color: "#0f172a", textAlign: "center", fontSize: 17, fontWeight: "700" },
  titleDark: { color: "#f1f5f9" },
  headerSpacer: { width: 88 },
  notice: { paddingHorizontal: 12, paddingVertical: 8, color: "#334155", fontSize: 12, lineHeight: 18 },
  noticeDark: { color: "#cbd5e1" },
  error: { paddingHorizontal: 12, paddingBottom: 8, color: "#b91c1c", fontSize: 12 },
  errorDark: { color: FEEDBACK_COLORS.dark.error },
  webView: { flex: 1, backgroundColor: "#fff" },
  loading: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#fff",
  },
});
