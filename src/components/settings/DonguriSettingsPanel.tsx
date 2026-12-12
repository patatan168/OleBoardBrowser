import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { LIGHT_MODE_CONTRAST_COLORS } from "@/constants/contrastColors";
import { FEEDBACK_COLORS } from "@/constants/feedbackColors";
import { INPUT_PLACEHOLDER_COLOR, LINK_COLORS } from "@/constants/theme";
import { openExternalUrl } from "@/functions/common/openExternalUrl";
import {
  DONGURI_ORIGIN,
  type DonguriAuthStatus,
  loadDonguriAuthStatus,
  loginDonguri,
  logoutDonguri,
  refreshDonguriAuthStatus,
} from "@/functions/post/donguriAuth";

const LOGGED_OUT_STATUS: DonguriAuthStatus = { loggedIn: false, accountLabel: null };

/** どんぐりのログイン状態確認、メール認証、ログアウトを提供する。 */
export function DonguriSettingsPanel() {
  const { isDark } = useAppTheme();
  const [status, setStatus] = useState<DonguriAuthStatus>(LOGGED_OUT_STATUS);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(true);
  const [verified, setVerified] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  /** 保存Cookieを先に表示し、公式サイトで有効性を確認する。 */
  const refreshStatus = useCallback(async () => {
    setLoading(true);
    setVerified(false);
    setMessage(null);
    try {
      const localStatus = await loadDonguriAuthStatus();
      setStatus(localStatus);
      setStatus(await refreshDonguriAuthStatus());
      setVerified(true);
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : "ログイン状態を確認できませんでした");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  /** 入力した認証情報を保存せず、取得したacorn Cookieだけを投稿経路へ反映する。 */
  const login = async () => {
    setLoading(true);
    setMessage(null);
    try {
      const nextStatus = await loginDonguri(email, password);
      setStatus(nextStatus);
      setVerified(true);
      setPassword("");
      setMessage("どんぐりシステムへログインしました");
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : "ログインできませんでした");
    } finally {
      setLoading(false);
    }
  };

  /** 公式ログアウト後に端末のacorn Cookieだけを削除する。 */
  const logout = async () => {
    setLoading(true);
    setMessage(null);
    try {
      await logoutDonguri();
      setStatus(LOGGED_OUT_STATUS);
      setVerified(true);
      setPassword("");
      setMessage("ログアウトしました");
    } finally {
      setLoading(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
      <View style={[styles.statusCard, isDark && styles.surfaceDark]}>
        <View style={styles.statusHeader}>
          <View
            style={[
              styles.statusDot,
              {
                backgroundColor: status.loggedIn
                  ? isDark
                    ? FEEDBACK_COLORS.dark.success
                    : FEEDBACK_COLORS.light.success
                  : "#94a3b8",
              },
            ]}
          />
          <Text style={[styles.statusTitle, isDark && styles.textDark]}>
            {loading ? "確認中" : status.loggedIn ? (verified ? "ログイン済み" : "Cookie保存済み") : "未ログイン"}
          </Text>
          {loading ? <ActivityIndicator size="small" /> : null}
        </View>
        <Text style={[styles.statusDescription, isDark && styles.secondaryTextDark]}>
          {status.loggedIn
            ? (status.accountLabel ?? (verified ? "有効などんぐりCookieを使用しています" : "状態を再確認してください"))
            : "投稿時の自動取得、またはメール認証でログインできます"}
        </Text>
        <Pressable
          accessibilityRole="button"
          disabled={loading}
          onPress={() => void refreshStatus()}
          style={styles.linkButton}
        >
          <Text style={[styles.linkText, isDark && styles.linkTextDark]}>状態を再確認</Text>
        </Pressable>
      </View>

      {status.loggedIn ? (
        <Pressable
          accessibilityRole="button"
          disabled={loading}
          onPress={() => void logout()}
          style={[styles.secondaryButton, isDark && styles.secondaryButtonDark, loading && styles.disabled]}
        >
          <Text style={[styles.secondaryButtonText, isDark && styles.textDark]}>ログアウト</Text>
        </Pressable>
      ) : (
        <View style={[styles.formCard, isDark && styles.surfaceDark]}>
          <Text style={[styles.sectionTitle, isDark && styles.textDark]}>メールアドレスでログイン</Text>
          <Text style={[styles.description, isDark && styles.secondaryTextDark]}>
            どんぐりシステムに登録済みのメールアドレスを使用します。入力した認証情報は保存しません。
            {Platform.OS === "web" ? " Web版ではアプリの中継を経由して公式サイトへ送信します。" : null}
          </Text>
          <Text style={[styles.label, isDark && styles.textDark]}>メールアドレス</Text>
          <TextInput
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            onChangeText={setEmail}
            placeholder="you@example.com"
            placeholderTextColor={isDark ? "#94a3b8" : INPUT_PLACEHOLDER_COLOR}
            style={[styles.input, isDark && styles.inputDark]}
            value={email}
          />
          <Text style={[styles.label, isDark && styles.textDark]}>パスワード</Text>
          <TextInput
            autoCapitalize="none"
            autoComplete="current-password"
            onChangeText={setPassword}
            onSubmitEditing={() => void login()}
            placeholder="パスワード"
            placeholderTextColor={isDark ? "#94a3b8" : INPUT_PLACEHOLDER_COLOR}
            secureTextEntry
            style={[styles.input, isDark && styles.inputDark]}
            value={password}
          />
          <Pressable
            accessibilityRole="button"
            disabled={loading || !email.trim() || !password}
            onPress={() => void login()}
            style={[styles.primaryButton, (loading || !email.trim() || !password) && styles.disabled]}
          >
            {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryButtonText}>ログイン</Text>}
          </Pressable>
        </View>
      )}

      {message ? (
        <Text accessibilityLiveRegion="polite" style={[styles.message, isDark && styles.secondaryTextDark]}>
          {message}
        </Text>
      ) : null}

      <View style={[styles.infoCard, isDark && styles.surfaceDark]}>
        <Text style={[styles.sectionTitle, isDark && styles.textDark]}>アカウント登録・管理</Text>
        <Text style={[styles.description, isDark && styles.secondaryTextDark]}>
          新規登録、パスワード変更、装備などはどんぐり公式サイトで行います。
        </Text>
        <Pressable
          accessibilityRole="link"
          onPress={() => void openExternalUrl(DONGURI_ORIGIN)}
          style={styles.linkButton}
        >
          <Text style={[styles.linkText, isDark && styles.linkTextDark]}>どんぐり公式サイトを開く</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 14 },
  statusCard: { padding: 16, borderRadius: 14, backgroundColor: "#f8fafc", borderWidth: 1, borderColor: "#e2e8f0" },
  statusHeader: { flexDirection: "row", alignItems: "center", gap: 8 },
  statusDot: { width: 10, height: 10, borderRadius: 5 },
  statusTitle: { flex: 1, color: "#0f172a", fontSize: 17, fontWeight: "700" },
  statusDescription: { marginTop: 8, color: "#64748b", fontSize: 13, lineHeight: 19 },
  formCard: { padding: 16, borderRadius: 14, backgroundColor: "#fff", borderWidth: 1, borderColor: "#e2e8f0" },
  infoCard: { padding: 16, borderRadius: 14, backgroundColor: "#fff", borderWidth: 1, borderColor: "#e2e8f0" },
  sectionTitle: { color: "#0f172a", fontSize: 16, fontWeight: "700" },
  description: { marginTop: 6, marginBottom: 12, color: "#64748b", fontSize: 13, lineHeight: 19 },
  label: { marginTop: 10, marginBottom: 6, color: "#334155", fontSize: 13, fontWeight: "600" },
  input: {
    minHeight: 48,
    paddingHorizontal: 13,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#cbd5e1",
    color: "#0f172a",
    backgroundColor: "#fff",
  },
  inputDark: { color: "#f1f5f9", borderColor: "#475569", backgroundColor: "#202632" },
  primaryButton: {
    minHeight: 48,
    marginTop: 16,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: LIGHT_MODE_CONTRAST_COLORS.primaryOrange,
  },
  primaryButtonText: { color: "#fff", fontSize: 15, fontWeight: "700" },
  secondaryButton: {
    minHeight: 48,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "#cbd5e1",
    backgroundColor: "#fff",
  },
  secondaryButtonDark: { borderColor: "#475569", backgroundColor: "#202632" },
  secondaryButtonText: { color: "#334155", fontSize: 15, fontWeight: "700" },
  linkButton: { minHeight: 40, alignSelf: "flex-start", justifyContent: "center" },
  linkText: { color: LINK_COLORS.light, fontSize: 14, fontWeight: "700" },
  linkTextDark: { color: LINK_COLORS.dark },
  message: { paddingHorizontal: 4, color: "#475569", fontSize: 13, lineHeight: 19 },
  surfaceDark: { backgroundColor: "#202632", borderColor: "#303846" },
  textDark: { color: "#f1f5f9" },
  secondaryTextDark: { color: "#cbd5e1" },
  disabled: { opacity: 0.5 },
});
