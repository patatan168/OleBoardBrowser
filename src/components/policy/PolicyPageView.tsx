import { useState } from "react";
import { Button, Platform, StyleSheet, Text, View } from "react-native";
import { WebView } from "react-native-webview";
import { useAppTheme } from "@/components/theme/AppThemeProvider";

import { parseExternalHttpUrl } from "@/functions/common/externalUrlPolicy";

const POLICY_ORIGIN = "https://patatan.tech";
const FRAME_PERMISSIONS = "allow-forms allow-scripts allow-same-origin";

export const POLICY_PAGES = {
  childSafety: {
    title: "子どもの安全基準・報告",
    uri: encodeURI(`${POLICY_ORIGIN}/ole-board-browser子どもの安全基準に関するポリシー/`),
  },
  privacy: {
    title: "プライバシーポリシー",
    uri: encodeURI(`${POLICY_ORIGIN}/ole-board-browserプライバシーポリシー/`),
  },
} as const;

type PolicyPage = (typeof POLICY_PAGES)[keyof typeof POLICY_PAGES];

/** 表示先フレームの遷移先をCSPで制限し、別窓や親画面への遷移をsandboxで止める。 */
function createPolicyDocument(page: PolicyPage) {
  return `<!doctype html>
<html lang="ja"><head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; frame-src ${POLICY_ORIGIN}; style-src 'unsafe-inline'; base-uri 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>html,body,iframe{width:100%;height:100%;margin:0;border:0;display:block}</style>
</head><body><iframe sandbox="${FRAME_PERMISSIONS}" title="${page.title}" src="${page.uri}"></iframe></body></html>`;
}

/** 運営者の公開ページを表示し、通信障害時は元のURLから再試行する。 */
export function PolicyPageView({ page }: { page: PolicyPage }) {
  const [failed, setFailed] = useState(false);
  const { isDark } = useAppTheme();
  const html = createPolicyDocument(page);
  if (Platform.OS === "web") {
    return <iframe title={page.title} sandbox={FRAME_PERMISSIONS} srcDoc={html} style={{ flex: 1, border: 0 }} />;
  }
  if (failed) {
    return (
      <View style={styles.error}>
        <Text style={{ color: isDark ? "#f1f5f9" : "#0f172a" }}>ページを読み込めませんでした。</Text>
        <Button title="再読み込み" onPress={() => setFailed(false)} />
      </View>
    );
  }
  return (
    <WebView
      source={{ html }}
      startInLoadingState
      // 許可外URLをOSへ渡さず、アプリ側の判定で拒否する。
      originWhitelist={["*"]}
      onShouldStartLoadWithRequest={({ url }) =>
        url === "about:blank" || parseExternalHttpUrl(url)?.origin === POLICY_ORIGIN
      }
      allowFileAccess={false}
      allowFileAccessFromFileURLs={false}
      allowUniversalAccessFromFileURLs={false}
      mixedContentMode="never"
      thirdPartyCookiesEnabled={false}
      javaScriptCanOpenWindowsAutomatically={false}
      setSupportMultipleWindows={false}
      onError={() => setFailed(true)}
      onHttpError={() => setFailed(true)}
    />
  );
}

const styles = StyleSheet.create({
  error: { flex: 1, alignItems: "center", justifyContent: "center", gap: 16 },
});
